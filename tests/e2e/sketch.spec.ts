import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test as base, expect, type Page } from '@playwright/test';
import { fixturesFolder } from '../../cli/conformance.ts';
import type { PcadDocument, SketchFeature } from '../../src/core/doc/types.ts';

// The computer that runs this may be busy.
base.setTimeout(120_000);
const patient = expect.configure({ timeout: 20_000 });

const test = base.extend({
  page: async ({ page }, use) => {
    const errors: string[] = [];
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    page.on('pageerror', (e) => errors.push(String(e)));
    // The policy of the live site, to prove that it still suffices.
    await page.route(/\/(\?test)?$/, async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        headers: { ...response.headers(), 'content-security-policy': "script-src 'self' 'wasm-unsafe-eval'" },
      });
    });
    await page.goto('./?test');
    await settled(page);
    await use(page);
    expect(errors).toEqual([]);
  },
});

const settled = (page: Page) =>
  patient(page.getByTestId('status')).toHaveAttribute('data-busy', 'false', { timeout: 60_000 });
const documentOf = (page: Page) =>
  page.evaluate(() => window.__pocketcad.document()) as Promise<PcadDocument>;
const sketchOf = async (page: Page) =>
  (await documentOf(page)).features.findLast((f) => f.type === 'sketch') as SketchFeature;
const volumeIs = (page: Page, expected: number) =>
  patient
    .poll(async () => Number(await page.getByTestId('volume').textContent()) / expected)
    .toBeCloseTo(1, 7);
const dofIs = (page: Page, n: number) =>
  patient(page.getByTestId('freedom')).toHaveAttribute('data-dof', String(n));
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const tool = (page: Page, name: string) =>
  page.getByRole('toolbar', { name: 'Sketch tools' }).getByRole('button', { name, exact: true });
const constraint = (page: Page, name: string) =>
  page.getByRole('toolbar', { name: 'Add a constraint' }).getByRole('button', { name, exact: true });

async function onScreen(page: Page, x: number, y: number): Promise<{ x: number; y: number }> {
  const at = await page.evaluate(([x, y]) => window.__pocketcad.onScreen(x, y), [x, y]);
  if (!at) throw new Error('no sketch is open');
  return at;
}
async function click(page: Page, x: number, y: number): Promise<void> {
  const at = await onScreen(page, x, y);
  await page.mouse.click(at.x, at.y);
}
async function shot(page: Page, name: string): Promise<void> {
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `${name}.png`) });
}
/** Types the number into the dimension that has just been added. */
async function type(page: Page, value: number): Promise<void> {
  const field = page.getByTestId('drawing').getByRole('textbox');
  await patient(field).toBeFocused();
  await field.fill(String(value));
  await field.press('Enter');
  await patient(field).toHaveCount(0);
}

/** Area of a circle of 64 chords. */
const disc = (r: number) => 32 * r * r * Math.sin(Math.PI / 32);

/** A rectangle from the origin with a circle in it, 0 degrees of freedom: 60 x 40, hole of radius 8 in the middle. */
async function drawPlate(page: Page): Promise<void> {
  await button(page, 'New sketch on XY').click();
  await dofIs(page, 0);
  await tool(page, 'Rectangle').click();
  await click(page, 0, 0);
  await click(page, 50, 30);
  await dofIs(page, 2);
  await tool(page, 'Circle').click();
  await click(page, 20, 15);
  await click(page, 30, 15);
  await dofIs(page, 5);
  await tool(page, 'Select').click();
  for (const [x, y, name, value] of [
    [25, 0, 'Distance', 60],
    [60, 15, 'Distance', 40],
  ] as const) {
    await click(page, x, y);
    await constraint(page, name).click();
    await type(page, value);
  }
  const at = async () => {
    const s = await sketchOf(page);
    const c = s.entities.find((e) => e.type === 'circle')!;
    const p = s.entities.find((e) => e.id === c.center)!;
    return p.type === 'point' ? { x: p.x, y: p.y, r: c.r } : { x: 0, y: 0, r: 0 };
  };
  let c = await at();
  await click(page, c.x, c.y + c.r);
  await constraint(page, 'Radius').click();
  await type(page, 8);
  c = await at();
  await click(page, 0, 0);
  await click(page, c.x, c.y);
  await constraint(page, 'Distance across').click();
  await type(page, 30);
  c = await at();
  await click(page, 0, 0);
  await click(page, c.x, c.y);
  await constraint(page, 'Distance up').click();
  await type(page, 20);
  await dofIs(page, 0);
  await patient(page.getByTestId('freedom')).toContainText('Fully constrained');
}

async function save(page: Page): Promise<string> {
  const waiting = page.waitForEvent('download');
  await button(page, 'Save').click();
  return readFileSync(await (await waiting).path(), 'utf8');
}
async function open(page: Page, text: string): Promise<void> {
  const chooser = page.waitForEvent('filechooser');
  await button(page, 'Open').click();
  await (await chooser).setFiles({
    name: 'part.pcad',
    mimeType: 'application/json',
    buffer: Buffer.from(text),
  });
}

test('plate with a hole: draw, constrain, pad, change, pocket, undo, redo, save, open', async ({
  page,
}, info) => {
  await drawPlate(page);
  await shot(page, `sketch-desktop-${info.project.name}`);
  await button(page, 'Finish').click();
  await button(page, 'Pad').click();
  await volumeIs(page, (2400 - disc(8)) * 10);
  await settled(page);
  await shot(page, `pad-desktop-${info.project.name}`);

  // A dimension of the earlier sketch rebuilds the solid.
  await button(page, 'Edit sketch').click();
  await page
    .getByTestId('drawing')
    .getByRole('button', { name: /^Distance 60 mm/ })
    .click();
  await type(page, 80);
  await volumeIs(page, (3200 - disc(8)) * 10);
  await dofIs(page, 0);
  await button(page, 'Finish').click();

  // A pocket 4 deep from the top.
  await page.getByLabel('Offset along the normal').last().focus();
  const offset = page.getByRole('region', { name: 'Features' }).getByLabel('Offset along the normal');
  await offset.fill('10');
  await offset.press('Enter');
  await button(page, 'New sketch on XY').click();
  await tool(page, 'Rectangle').click();
  await click(page, 50, 10);
  await click(page, 70, 20);
  await button(page, 'Finish').click();
  await page.getByLabel('Result').selectOption('subtract');
  await page.getByLabel('Depth below the sketch').fill('4');
  await page.getByLabel('Depth below the sketch').press('Enter');
  await button(page, 'Cut pocket').click();
  const pocketed = (3200 - disc(8)) * 10 - 20 * 10 * 4;
  await volumeIs(page, pocketed);
  await settled(page);
  await patient(page.getByTestId('features').getByRole('button', { name: /Pocket$/ })).toHaveCount(1);
  await shot(page, `pocket-desktop-${info.project.name}`);

  // The pad and the subtract come and go together.
  const full = await documentOf(page);
  await button(page, 'Undo').click();
  await volumeIs(page, (3200 - disc(8)) * 10);
  expect((await documentOf(page)).features).toHaveLength(full.features.length - 2);
  await button(page, 'Redo').click();
  await volumeIs(page, pocketed);
  expect(await documentOf(page)).toEqual(full);

  const text = await save(page);
  expect(JSON.parse(text)).toEqual(full);
  expect(full).toMatchObject({ version: 2, requires: ['sketch'] });
  await page.reload();
  await settled(page);
  await open(page, text);
  await volumeIs(page, pocketed);
  expect(await documentOf(page)).toEqual(full);
  expect(JSON.parse(await save(page))).toEqual(full);
});

test('undo goes all the way back and redo all the way forward', async ({ page }) => {
  const start = await documentOf(page);
  await drawPlate(page);
  const end = await documentOf(page);
  let steps = 0;
  while (await button(page, 'Undo').isEnabled()) {
    await page.keyboard.press('Control+z');
    steps++;
    expect(steps).toBeLessThan(50);
  }
  expect(await documentOf(page)).toEqual(start);
  for (let i = 0; i < steps; i++) await page.keyboard.press('Control+Shift+z');
  expect(await documentOf(page)).toEqual(end);
  await patient(button(page, 'Redo')).toBeDisabled();
});

test('dragging solves while the pointer moves, and is one step', async ({ page }) => {
  await button(page, 'New sketch on XZ').click();
  await tool(page, 'Rectangle').click();
  await click(page, 0, 0);
  await click(page, 30, 20);
  await tool(page, 'Select').click();
  const before = await sketchOf(page);
  const [from, to] = [await onScreen(page, 30, 20), await onScreen(page, 45, 35)];
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  const half = await page.locator('.drawing .curves path').first().getAttribute('d');
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await patient(page.locator('.drawing .curves path').first()).not.toHaveAttribute('d', half!);
  expect(await sketchOf(page)).toEqual(before);
  await page.mouse.up();
  const points = (await sketchOf(page)).entities.flatMap((e) =>
    e.type === 'point' ? [[e.x, e.y].map((v) => Math.round(v * 10) / 10 + 0)] : [],
  );
  expect(points).toEqual([
    [0, 0],
    [45, 0],
    [45, 35],
    [0, 35],
  ]);
  await page.keyboard.press('Control+z');
  expect(await sketchOf(page)).toEqual(before);
});

test('a line chain with an arc closes, and construction stays out of the outline', async ({ page }) => {
  await button(page, 'New sketch on YZ').click();
  await tool(page, 'Line').click();
  for (const [x, y] of [
    [0, 0],
    [40, 0],
    [40, 20],
    [0, 20],
  ])
    await click(page, x, y);
  await page.keyboard.press('Escape');
  await patient(page.getByTestId('profile')).toContainText('Not ready');
  // From the top left down to the origin: counter-clockwise, so it bulges to the left.
  await tool(page, 'Arc').click();
  await click(page, 0, 10);
  await click(page, 0, 20);
  await click(page, 0, 0);
  await patient(page.getByTestId('profile')).toContainText('ready for a pad');
  await tool(page, 'Construction').click();
  await tool(page, 'Line').click();
  await click(page, -20, 30);
  await click(page, 50, 30);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await patient(page.getByTestId('profile')).toContainText('ready for a pad');
  await tool(page, 'Point').click();
  await click(page, 20, 10);
  await button(page, 'Finish').click();
  await button(page, 'Pad').click();
  // Half a disc of 16 chords on a 40 x 20 rectangle.
  await volumeIs(page, (800 + 8 * 100 * Math.sin(Math.PI / 16)) * 10);
});

test('conflicts and redundant constraints are told in words', async ({ page }, info) => {
  await drawPlate(page);
  const before = await documentOf(page);
  await click(page, 45, 40);
  await constraint(page, 'Distance').click();
  // The same width again fits, and says nothing new.
  await page.keyboard.press('Escape');
  await patient(page.getByTestId('redundant')).toContainText('Distance 60 mm: point 1, point 2');
  await patient(page.getByTestId('freedom')).toContainText('redundant');
  await page
    .getByTestId('constraints')
    .getByRole('button', { name: /^Distance 60 mm/ })
    .last()
    .click();
  await page.getByLabel('Value').fill('70');
  await page.getByLabel('Value').press('Enter');
  await patient(page.getByTestId('sketch-panel').getByRole('alert')).toContainText('cannot all be true');
  await page
    .getByTestId('constraints')
    .getByRole('button', { name: /^Delete: Distance 60/ })
    .last()
    .click();
  await patient(page.getByTestId('redundant')).toHaveCount(0);
  expect((await documentOf(page)).features).toEqual(before.features);

  // The corner of the rectangle cannot be on the circle as well.
  await click(page, 60, 40);
  await click(page, 30, 28);
  await constraint(page, 'Point on').click();
  const refusal = page.getByTestId('refusal');
  await patient(refusal).toContainText('Nothing was changed');
  await patient(refusal).toContainText('Radius 8 mm: circle 1');
  await shot(page, `conflict-desktop-${info.project.name}`);
  expect((await documentOf(page)).features).toEqual(before.features);
  await button(page, 'Add it as a reference that only measures').click();
  await patient(refusal).toHaveCount(0);
  expect((await sketchOf(page)).constraints?.at(-1)).toMatchObject({ type: 'point_on', driving: false });
  await dofIs(page, 0);
});

test('every type of constraint can be added from the selection', async ({ page }) => {
  const P = (id: string, x: number, y: number) => ({ id, type: 'point', x, y });
  const L = (id: string, a: string, b: string) => ({ id, type: 'line', a, b });
  const C = (id: string, center: string, r: number) => ({ id, type: 'circle', center, r, segments: 32 });
  const sketch = {
    id: 's',
    type: 'sketch',
    plane: 'XY',
    entities: [
      P('a', -50, -40),
      P('b', -10, -36),
      P('c', -50, 0),
      P('d', -14, 6),
      P('e', 20, -20),
      P('f', 24, 20),
      P('o', 45, -20),
      P('u', 45, 25),
      P('m', -30, 30),
      L('ab', 'a', 'b'),
      L('cd', 'c', 'd'),
      L('ef', 'e', 'f'),
      C('co', 'o', 8),
      C('cu', 'u', 6),
    ],
  };
  const text = JSON.stringify({
    format: 'pocketcad',
    version: 2,
    requires: ['sketch'],
    features: [{ id: 'box', type: 'box', x: 1, y: 1, z: 1 }, sketch],
    root: 'box',
  });
  const [ab, cd, ef] = [
    [-30, -38],
    [-32, 3],
    [22, 0],
  ];
  const [a, b, c, d, m] = [
    [-50, -40],
    [-10, -36],
    [-50, 0],
    [-14, 6],
    [-30, 30],
  ];
  const [co, cu] = [
    [45, -12],
    [45, 31],
  ];
  const cases: [string, string, number[][]][] = [
    ['Same place', 'coincident', [b, d]],
    ['Point on', 'point_on', [m, cd]],
    ['Point on', 'point_on', [m, co]],
    ['Horizontal', 'horizontal', [ab]],
    ['Vertical', 'vertical', [a, c]],
    ['Parallel', 'parallel', [ab, cd]],
    ['Right angle', 'perpendicular', [ab, ef]],
    ['Equal size', 'equal', [ab, cd]],
    ['Equal size', 'equal', [co, cu]],
    ['Tangent', 'tangent', [ef, co]],
    ['Tangent', 'tangent', [co, cu]],
    ['Symmetric', 'symmetric', [a, c, ef]],
    ['Midpoint', 'midpoint', [cd, m]],
    ['Fix', 'fix', [a]],
    ['Distance', 'distance', [m, cd]],
    ['Distance across', 'distance_x', [a, b]],
    ['Distance up', 'distance_y', [a, m]],
    ['Radius', 'radius', [co]],
    ['Diameter', 'diameter', [cu]],
    ['Angle', 'angle', [ab, cd]],
  ];
  await open(page, text);
  await page
    .getByTestId('features')
    .getByRole('button', { name: /Sketch$/ })
    .click();
  await button(page, 'Edit sketch').click();
  await dofIs(page, 20);
  // The view must hold still, so that the same places are clicked each time.
  for (const [name, type, places] of cases) {
    await test.step(`${name} ${places.length}`, async () => {
      for (const [x, y] of places) await click(page, x, y);
      await constraint(page, name).click();
      expect((await sketchOf(page)).constraints?.at(-1)?.type).toBe(type);
      await patient(page.getByTestId('freedom')).not.toHaveAttribute('data-dof', '20');
      await patient(page.getByTestId('freedom')).not.toContainText('not met');
      if (await page.locator('.dimension-input').count()) await page.keyboard.press('Escape');
      await button(page, 'Undo').click();
      await dofIs(page, 20);
    });
  }
  expect(new Set(cases.map((c) => c[1])).size).toBe(17);
});

test('a constraint of an unknown type makes the sketch read-only until it is deleted', async ({ page }) => {
  await open(
    page,
    readFileSync(join(dirname(fixturesFolder()), 'cad-v2', 'unknown-constraint.pcad'), 'utf8'),
  );
  const before = await documentOf(page);
  await page
    .getByTestId('features')
    .getByRole('button', { name: /Sketch$/ })
    .click();
  await button(page, 'Edit sketch').click();
  await patient(tool(page, 'Line')).toBeDisabled();
  await patient(page.getByTestId('sketch-panel')).toContainText('Delete that constraint to edit');
  expect(JSON.parse(await save(page))).toEqual(before);
  await button(page, 'Delete: A kind of constraint this app does not know').click();
  await patient(tool(page, 'Line')).toBeEnabled();
});
