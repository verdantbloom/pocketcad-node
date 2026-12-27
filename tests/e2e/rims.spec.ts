import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test as base, expect, type Page } from '@playwright/test';
import type { PcadDocument, SketchFeature, Vec2 } from '../../src/core/doc/types.ts';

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

const settled = (page: Page) => expect(page.getByTestId('status')).toHaveAttribute('data-busy', 'false');
const documentOf = (page: Page) =>
  page.evaluate(() => window.__pocketcad.document()) as Promise<PcadDocument>;
const sketchOf = async (page: Page) =>
  (await documentOf(page)).features.findLast((f) => f.type === 'sketch') as SketchFeature;
const volumeIs = (page: Page, expected: number) =>
  expect
    .poll(async () => Number(await page.getByTestId('volume').textContent({ timeout: 1000 })) / expected)
    .toBeCloseTo(1, 7);
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const step = (page: Page, name: RegExp) => page.getByTestId('features').getByRole('button', { name });
const panel = (page: Page) => page.getByTestId('properties');

async function click(page: Page, x: number, y: number): Promise<void> {
  const at = await page.evaluate(([x, y]) => window.__pocketcad.onScreen(x, y), [x, y]);
  if (!at) throw new Error('no sketch is open');
  await page.mouse.click(at.x, at.y);
}
async function clickModel(page: Page, ...p: [number, number, number]): Promise<void> {
  const at = await page.evaluate((p) => window.__pocketcad.modelOnScreen(...p), p);
  if (!at) throw new Error('no view');
  await page.mouse.click(at.x, at.y);
}
async function fill(page: Page, label: string, value: number, within = panel(page)): Promise<void> {
  const field = within.getByLabel(label, { exact: true });
  await field.fill(String(value));
  await field.press('Enter');
}
async function shot(page: Page, name: string): Promise<void> {
  if (!process.env.SHOTS) return;
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(process.env.SHOTS, `${name}.png`) });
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

// ---- volumes, worked out here without the app ----

const rectangle = (w: number, h: number): Vec2[] => [
  [0, 0],
  [w, 0],
  [w, h],
  [0, h],
];

/** Moving every edge of an outline inwards by x leaves area - length * x + bend * x^2. */
function measures(points: Vec2[]) {
  let [area, length, bend] = [0, 0, 0];
  points.forEach(([x, y], i) => {
    const [x1, y1] = points[(i + 1) % points.length];
    const [x2, y2] = points[(i + 2) % points.length];
    const turn = Math.atan2(
      (x1 - x) * (y2 - y1) - (y1 - y) * (x2 - x1),
      (x1 - x) * (x2 - x1) + (y1 - y) * (y2 - y1),
    );
    area += (x * y1 - x1 * y) / 2;
    length += Math.hypot(x1 - x, y1 - y);
    bend += Math.tan(turn / 2);
  });
  return { area, length, bend };
}

/** What a rim with these steps (inset, distance from the end) takes off a prism; for a mouth, minus what it adds. */
function takenOff(points: Vec2[], steps: Vec2[], sign: 1 | -1 = 1): number {
  const { length, bend } = measures(points);
  let sum = 0;
  for (let i = 0; i + 1 < steps.length; i++) {
    const [[x0, y0], [x1, y1]] = [steps[i], steps[i + 1]];
    const mean = (x0 + x1) / 2;
    const square = (x0 * x0 + x0 * x1 + x1 * x1) / 3;
    sum += (y0 - y1) * (sign * length * mean - bend * square);
  }
  return sum;
}
const roundSteps = (r: number, n = 8): Vec2[] =>
  Array.from({ length: n + 1 }, (_, k) => {
    const a = (Math.PI * k) / 2 / n;
    return [r * (1 - Math.cos(a)), r * (1 - Math.sin(a))];
  });
const bevelSteps = (d: number, d2 = d): Vec2[] => [
  [0, d2],
  [d, 0],
];

/** 50 x 30 with the corner at (50, 0) rounded in 16 steps. */
function roundedPlate(r: number): Vec2[] {
  const arc = Array.from({ length: 17 }, (_, k): Vec2 => {
    const a = (Math.PI * k) / 2 / 16;
    return [50 - r + r * Math.sin(a), r - r * Math.cos(a)];
  });
  return [[0, 0], ...arc, [50, 30], [0, 30]];
}

test('a rounded corner, a rounded top and a bevelled pocket: change, too large, undo, redo, save, open', async ({
  page,
}, info) => {
  await button(page, 'New sketch on XY').click();
  await button(page, 'Rectangle').click();
  await click(page, 0, 0);
  await click(page, 50, 30);
  await button(page, 'Select').click();

  // With its size held, changing the corner later leaves the rest alone.
  for (const [x, y] of [
    [25, 0],
    [50, 15],
  ]) {
    await click(page, x, y);
    await button(page, 'Distance').click();
    await page.getByTestId('drawing').getByRole('textbox').press('Enter');
  }
  await expect(page.getByTestId('freedom')).toHaveAttribute('data-dof', '0');

  // By its two lines. The first size that is asked for does not fit.
  await click(page, 10, 0);
  await click(page, 50, 25);
  await button(page, 'Round corner').click();
  const form = page.getByRole('region', { name: 'Round corner' });
  await shot(page, `corner-form-desktop-${info.project.name}`);
  const before = await documentOf(page);
  await fill(page, 'Radius', 40, form);
  await form.getByRole('button', { name: 'Round corner' }).click();
  await expect(page.getByTestId('refusal')).toContainText('That size does not fit');
  expect(await documentOf(page)).toEqual(before);
  await fill(page, 'Radius', 6, form);
  await form.getByRole('button', { name: 'Round corner' }).click();
  await expect(form).toHaveCount(0);
  await expect(page.getByTestId('refusal')).toHaveCount(0);
  await expect(page.getByTestId('freedom')).toHaveAttribute('data-dof', '0');
  expect((await sketchOf(page)).entities.filter((e) => e.type === 'arc')).toHaveLength(1);
  await shot(page, `corner-desktop-${info.project.name}`);
  await button(page, 'Finish').click();
  await button(page, 'Pad').click();
  const padded = measures(roundedPlate(6)).area * 10;
  await volumeIs(page, padded);

  // The top, all the way round.
  await button(page, 'Round edges').click();
  await expect(panel(page).getByLabel('Where')).toHaveValue('top');
  let part = padded - takenOff(roundedPlate(6), roundSteps(2));
  await volumeIs(page, part);
  await fill(page, 'Radius', 3);
  part = padded - takenOff(roundedPlate(6), roundSteps(3));
  await volumeIs(page, part);
  await shot(page, `round-top-desktop-${info.project.name}`);

  // More than the corner arc has: told at the step, in words, and the file keeps it.
  await fill(page, 'Radius', 7);
  await expect(page.getByTestId('rim-fault')).toContainText('Too large: nothing would be left of arc 1');
  await expect(page.getByTestId('problems')).toContainText('Round edges: Too large');
  await expect(step(page, /⚠.*Round edges$/)).toHaveCount(1);
  await expect(page.getByTestId('status')).toContainText('No result');
  await shot(page, `too-large-desktop-${info.project.name}`);
  await button(page, 'Undo').click();
  await volumeIs(page, part);
  await expect(page.getByTestId('rim-fault')).toHaveCount(0);
  await button(page, 'Redo').click();
  await expect(page.getByTestId('rim-fault')).toBeVisible();
  await button(page, 'Undo').click();
  await volumeIs(page, part);

  // A pocket 10 x 10, 4 deep from the top. Its edges are done in the pocket itself.
  const offset = page.getByRole('region', { name: 'Features' }).getByLabel('Offset along the normal');
  await offset.fill('10');
  await offset.press('Enter');
  await button(page, 'New sketch on XY').click();
  await button(page, 'Rectangle').click();
  await click(page, 15, 10);
  await click(page, 25, 20);
  await button(page, 'Finish').click();
  await page.getByLabel('Result').selectOption('subtract');
  await fill(page, 'Depth below the sketch', 4);
  await button(page, 'Cut pocket').click();
  const pocketed = part - 10 * 10 * 4;
  await volumeIs(page, pocketed);
  await button(page, 'Bevel edges').click();
  const hole = rectangle(10, 10);
  const opening = pocketed + takenOff(hole, bevelSteps(2), -1);
  await volumeIs(page, opening);
  const rim = page.getByTestId('rim');
  await expect(rim.first().getByLabel('Where').locator('option:checked')).toHaveText('Opening of the pocket');
  await fill(page, 'Into the end', 1, rim.first());
  await fill(page, 'Along the wall', 1.5, rim.first());
  const bevelled = pocketed + takenOff(hole, bevelSteps(1, 1.5), -1);
  await volumeIs(page, bevelled);
  await button(page, 'Round edges').click();
  await expect(rim).toHaveCount(2);
  await fill(page, 'Radius', 1, rim.last());
  await expect(rim.last().getByLabel('Where').locator('option:checked')).toHaveText('Floor of the pocket');
  const end = bevelled + takenOff(hole, roundSteps(1));
  await volumeIs(page, end);
  await shot(page, `pocket-edges-desktop-${info.project.name}`);

  const full = await documentOf(page);
  expect(full).toMatchObject({ version: 2, requires: ['sketch', 'rims'] });
  expect(full.features.map((f) => f.type)).toEqual([
    'box',
    'sketch',
    'pad',
    'round',
    'sketch',
    'pad',
    'bevel',
    'round',
    'subtract',
  ]);
  // To the user it is one step.
  await expect(step(page, /Pocket$/)).toHaveCount(1);
  await expect(step(page, /Bevel edges$/)).toHaveCount(0);

  let steps = 0;
  while (await button(page, 'Undo').isEnabled()) {
    await button(page, 'Undo').click();
    expect(++steps).toBeLessThan(50);
  }
  expect((await documentOf(page)).features).toHaveLength(1);
  for (let i = 0; i < steps; i++) await button(page, 'Redo').click();
  expect(await documentOf(page)).toEqual(full);
  await volumeIs(page, end);

  const text = await save(page);
  expect(JSON.parse(text)).toEqual(full);
  await page.reload();
  await settled(page);
  await open(page, text);
  await volumeIs(page, end);
  expect(await documentOf(page)).toEqual(full);
  expect(JSON.parse(await save(page))).toEqual(full);

  // The radius of the corner is an ordinary dimension, and everything follows it.
  await step(page, /Sketch$/)
    .first()
    .click();
  await button(page, 'Edit sketch').click();
  await page
    .getByTestId('drawing')
    .getByRole('button', { name: /^Radius 6 mm/ })
    .click();
  const size = page.getByTestId('drawing').getByRole('textbox');
  await size.fill('8');
  await size.press('Enter');
  const outline = roundedPlate(8);
  const pocket = end - part;
  await volumeIs(page, measures(outline).area * 10 - takenOff(outline, roundSteps(3)) + pocket);
});

test('a corner is bevelled from its point, and other corners are refused in words', async ({ page }) => {
  await button(page, 'New sketch on XY').click();
  await button(page, 'Rectangle').click();
  await click(page, 0, 0);
  await click(page, 40, 30);
  await button(page, 'Select').click();
  await click(page, 40, 30);
  await button(page, 'Bevel corner').click();
  const form = page.getByRole('region', { name: 'Bevel corner' });
  await form
    .getByLabel(/^Along line/)
    .first()
    .fill('4');
  await form
    .getByLabel(/^Along line/)
    .first()
    .press('Enter');
  await form
    .getByLabel(/^Along line/)
    .last()
    .fill('6');
  await form
    .getByLabel(/^Along line/)
    .last()
    .press('Enter');
  await form.getByRole('button', { name: 'Bevel corner' }).click();
  await expect(form).toHaveCount(0);
  await expect(page.getByTestId('freedom')).toHaveAttribute('data-dof', '2');

  // Opposite sides have no corner.
  const before = await documentOf(page);
  await click(page, 0, 15);
  await click(page, 40, 10);
  await button(page, 'Round corner').click();
  await expect(page.getByTestId('refusal')).toContainText('exactly two straight lines');
  expect(await documentOf(page)).toEqual(before);
  await button(page, 'Finish').click();
  await button(page, 'Pad').click();
  await volumeIs(page, (1200 - 12) * 10);
});

test('edges are chosen by tapping walls and from the list', async ({ page }, info) => {
  await button(page, 'Bevel edges').click();
  await volumeIs(page, 8000 - takenOff(rectangle(20, 20), bevelSteps(2)));
  const last = async () => (await documentOf(page)).features.at(-1);

  await button(page, 'Choose in the view').click();
  await clickModel(page, 10, 0, 8);
  await volumeIs(page, 8000 - 40);
  expect(await last()).toMatchObject({ sides: ['x+'] });
  await clickModel(page, 0, -10, 8);
  // Two wedges that share a mitre at the corner.
  await volumeIs(page, 8000 - 80 + 8 / 3);
  await shot(page, `choose-edges-desktop-${info.project.name}`);
  // The rim itself belongs to its edge too.
  await clickModel(page, 9, 5, 19);
  await volumeIs(page, 8000 - 40);
  await clickModel(page, 0, -10, 8);
  await expect(page.getByTestId('pick-bar')).toContainText('At least one edge must stay chosen');
  expect(await last()).toMatchObject({ sides: ['y-'] });
  await button(page, 'Done').click();
  await expect(page.getByTestId('pick-bar')).toHaveCount(0);
  // Outside this mode a click changes nothing.
  await clickModel(page, 10, 0, 8);
  expect(await last()).toMatchObject({ sides: ['y-'] });

  await page.getByRole('checkbox', { name: 'Back, Y+' }).check();
  await volumeIs(page, 8000 - 80);
  await expect(page.getByRole('checkbox', { name: 'Front, Y-' })).toBeChecked();
  await page.getByLabel('Which edges').selectOption('all');
  expect(await last()).not.toHaveProperty('sides');
  // Without the step the file is an ordinary version 1 file again.
  await button(page, 'Delete this step').click();
  expect(await documentOf(page)).toMatchObject({ version: 1, root: 'box1' });
  expect(await documentOf(page)).not.toHaveProperty('requires');
});

test('steps whose edges cannot be rounded say so, and a boss gets a foot', async ({ page }) => {
  await button(page, 'Sphere').click();
  await expect(panel(page)).toContainText('A sphere has no edges to round or bevel.');
  await button(page, 'Union').click();
  await expect(panel(page)).toContainText('cannot be rounded or bevelled');
  await expect(button(page, 'Round edges')).toHaveCount(0);
  await button(page, 'Undo').click();
  await button(page, 'Undo').click();

  const offset = page.getByRole('region', { name: 'Features' }).getByLabel('Offset along the normal');
  await offset.fill('20');
  await offset.press('Enter');
  await button(page, 'New sketch on XY').click();
  await button(page, 'Rectangle').click();
  await click(page, -5, -5);
  await click(page, 5, 5);
  await button(page, 'Finish').click();
  await page.getByLabel('Result').selectOption('union');
  await button(page, 'Pad').click();
  await volumeIs(page, 9000);
  await button(page, 'Bevel edges').click();
  await page.getByLabel('Where').selectOption({ label: 'Foot, where it meets the part' });
  await volumeIs(page, 9000 - takenOff(rectangle(10, 10), bevelSteps(2), -1));
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('a corner and the edges of a solid', async ({ page }, info) => {
    await button(page, 'Features').click();
    await button(page, 'New sketch on XY').click();
    await button(page, 'Rectangle').click();
    await click(page, 0, 0);
    await click(page, 40, 30);
    await button(page, 'Select').click();
    await click(page, 40, 30);
    await button(page, 'Round corner').click();
    const form = page.getByRole('region', { name: 'Round corner' });
    await expect(form).toBeInViewport({ ratio: 1 });
    await shot(page, `corner-form-phone-${info.project.name}`);
    await form.getByRole('button', { name: 'Round corner' }).click();
    await shot(page, `corner-phone-${info.project.name}`);
    await button(page, 'Finish').click();
    await button(page, 'Pad').click();
    await settled(page);
    await button(page, 'Round edges').click();
    await settled(page);
    await shot(page, `round-edges-phone-${info.project.name}`);
    await button(page, 'Choose in the view').click();
    // The panel is out of the way, and comes back.
    await expect(panel(page)).toBeHidden();
    await expect(page.getByTestId('pick-bar')).toBeInViewport({ ratio: 1 });
    await clickModel(page, 20, 0, 4);
    await expect
      .poll(async () => (await documentOf(page)).features.at(-1))
      .toMatchObject({ type: 'round', sides: [expect.any(String)] });
    await settled(page);
    await shot(page, `choose-edges-phone-${info.project.name}`);
    await button(page, 'Done').click();
    await expect(panel(page)).toBeVisible();
  });
});
