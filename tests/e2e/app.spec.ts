import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test as base, expect, type Page } from '@playwright/test';
import { fixturesFolder } from '../../cli/conformance.ts';
import { closedProblem, volume } from '../../src/core/geom/mesh.ts';
import { readStl } from '../helpers/stl.ts';

interface Camera {
  target: [number, number, number];
  yaw: number;
  pitch: number;
  height: number;
}
declare global {
  interface Window {
    __pocketcad: {
      frames(): number;
      camera(): Camera;
      document(): unknown;
      onScreen(x: number, y: number): { x: number; y: number } | undefined;
      modelOnScreen(x: number, y: number, z: number): { x: number; y: number } | undefined;
      geometry(): { rebuild?: { milliseconds: number; result?: { volume: number } } };
    };
  }
}

/** Any console error, uncaught exception or failed request fails the test. */
const test = base.extend({
  page: async ({ page }, use) => {
    const errors: string[] = [];
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('requestfailed', (r) => errors.push(`${r.url()} ${r.failure()?.errorText}`));
    await page.goto('./?test');
    await settled(page);
    await use(page);
    expect(errors).toEqual([]);
  },
});

const fixture = (name: string) => readFileSync(join(fixturesFolder(), name), 'utf8');

async function settled(page: Page): Promise<void> {
  await expect(page.getByTestId('status')).toHaveAttribute('data-busy', 'false');
}

async function open(page: Page, name: string, text: string): Promise<void> {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Open' }).click();
  await (await chooser).setFiles({ name, mimeType: 'application/json', buffer: Buffer.from(text) });
}

const camera = (page: Page) => page.evaluate(() => window.__pocketcad.camera());
const shownVolume = async (page: Page) => Number(await page.getByTestId('volume').textContent());

async function downloadFrom(page: Page, button: string): Promise<{ name: string; bytes: Buffer }> {
  const waiting = page.waitForEvent('download');
  await page.getByRole('button', { name: button, exact: true }).click();
  const file = await waiting;
  return { name: file.suggestedFilename(), bytes: readFileSync(await file.path()) };
}

/** Plate 40 x 30 x 10 minus a 32-sided hole of radius r. */
const plateVolume = (r: number) => 12000 - 16 * r * r * Math.sin(Math.PI / 16) * 10;

test('plate with a hole: open, edit the radius, export STL', async ({ page }) => {
  await open(page, 'subtract-hole.pcad', fixture('subtract-hole.pcad'));
  await expect(page.getByTestId('volume')).toHaveText('11219.63871');
  await page.getByTestId('features').getByRole('button', { name: /^c/ }).click();
  const radius = page.getByLabel('Radius');
  await expect(radius).toHaveValue('5');
  await radius.fill('6');
  await radius.press('Enter');
  await expect(page.getByTestId('volume')).not.toHaveText('11219.63871');
  await settled(page);
  expect(Math.abs((await shownVolume(page)) / plateVolume(6) - 1)).toBeLessThan(1e-8);

  const { name, bytes } = await downloadFrom(page, 'Export STL');
  expect(name).toBe('fixture.stl');
  const stl = readStl(bytes);
  expect(bytes.length).toBe(84 + 50 * stl.count);
  expect(closedProblem(stl.mesh)).toBeUndefined();
  expect(Math.abs(volume(stl.mesh) / plateVolume(6) - 1)).toBeLessThan(1e-5);
});

test('build a part with the buttons', async ({ page }) => {
  expect(await shownVolume(page)).toBe(8000);
  await page.getByRole('button', { name: 'Cylinder', exact: true }).click();
  await page.getByRole('button', { name: 'Subtract', exact: true }).click();
  // Box 20 x 20 x 20 minus a hole of radius 5 right through it.
  const expected = 8000 - 16 * 25 * Math.sin(Math.PI / 16) * 20;
  await expect.poll(() => shownVolume(page)).toBeCloseTo(expected, 4);
  await expect(page.getByLabel('Base')).toHaveValue('box1');
  await expect(page.getByLabel('Cut away 1')).toHaveValue('cylinder1');
  await page.getByRole('button', { name: 'Delete last step' }).click();
  await page.getByTestId('features').getByRole('button', { name: /^box1/ }).click();
  await page.getByRole('button', { name: 'Show this step as the result' }).click();
  await expect.poll(() => shownVolume(page)).toBe(8000);
});

test('save, then open in a fresh page: same document, unknown fields kept', async ({ page }) => {
  await open(page, 'unknown-field.pcad', fixture('unknown-field.pcad'));
  await expect(page.getByTestId('volume')).toHaveText('1000');
  await page.getByLabel('Size X').fill('12.5');
  await page.getByLabel('Size X').press('Enter');
  await expect(page.getByTestId('volume')).toHaveText('1250');
  const { name, bytes } = await downloadFrom(page, 'Save');
  expect(name).toBe('fixture.pcad');
  const expected = JSON.parse(fixture('unknown-field.pcad'));
  expected.features[0].x = 12.5;
  expect(JSON.parse(bytes.toString())).toEqual(expected);
  expect(expected).toMatchObject({ version: 1, other: { keep: true }, features: [{ future: 1 }] });

  await page.reload();
  await settled(page);
  await open(page, name, bytes.toString());
  await expect(page.getByTestId('volume')).toHaveText('1250');
  expect(await page.evaluate(() => window.__pocketcad.document())).toEqual(expected);
});

test('a bad file is refused with the reason, and the open document stays', async ({ page }) => {
  await open(page, 'bad.pcad', fixture('invalid/later-input.pcad'));
  await expect(page.getByTestId('notice')).toContainText('Feature "m": input "a" comes later in the list');
  expect(await shownVolume(page)).toBe(8000);
});

test('a file can be dropped on the window', async ({ page }) => {
  const data = await page.evaluateHandle((text) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([text], 'box.pcad'));
    return transfer;
  }, fixture('box.pcad'));
  await page.dispatchEvent('main', 'drop', { dataTransfer: data });
  await expect(page.getByTestId('volume')).toHaveText('6000');
});

test('a bad number is explained next to the field and not applied', async ({ page }) => {
  const x = page.getByLabel('Size X');
  for (const [text, message] of [
    ['-3', 'must be greater than 0'],
    ['abc', '"abc" is not a number'],
    ['', 'Enter a number'],
  ]) {
    await x.fill(text);
    await x.press('Enter');
    await expect(page.getByRole('alert')).toContainText(message);
    await expect(x).toHaveValue(text);
  }
  expect(await shownVolume(page)).toBe(8000);
  await x.fill('20.0');
  await x.press('Enter');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(x).toHaveValue('20');
  await x.press('ArrowUp');
  await expect(page.getByTestId('volume')).toHaveText('8400');
});

test('an empty result is explained and cannot be exported', async ({ page }) => {
  await open(page, 'empty.pcad', fixture('invalid/empty-root.pcad'));
  await expect(page.getByTestId('problems')).toContainText('Feature "i": the result is empty');
  await expect(page.getByRole('button', { name: 'Export STL' })).toBeDisabled();
});

test('mouse: orbit, pan, zoom, fit', async ({ page }) => {
  const box = (await page.locator('.viewport').boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const drag = async (button: 'left' | 'middle' | 'right') => {
    await page.mouse.move(cx, cy);
    await page.mouse.down({ button });
    await page.mouse.move(cx + 60, cy + 30, { steps: 5 });
    await page.mouse.up({ button });
  };
  for (const button of ['left', 'middle', 'right'] as const) {
    const before = await camera(page);
    await drag(button);
    const after = await camera(page);
    expect(after.yaw).not.toBe(before.yaw);
    expect(after.pitch).toBeGreaterThan(before.pitch);
    expect(after.height).toBe(before.height);
  }
  const turned = await camera(page);
  await page.keyboard.down('Shift');
  await drag('middle');
  await page.keyboard.up('Shift');
  const panned = await camera(page);
  expect([panned.yaw, panned.pitch]).toEqual([turned.yaw, turned.pitch]);
  expect(panned.target).not.toEqual(turned.target);

  await page.mouse.move(cx, cy);
  await page.mouse.wheel(0, -300);
  await expect.poll(async () => (await camera(page)).height).toBeLessThan(panned.height);

  await page.keyboard.press('f');
  const fitted = await camera(page);
  expect(fitted.target.map((v) => Math.round(v * 1e9) / 1e9)).toEqual([0, 0, 10]);
  expect(fitted.height).toBeGreaterThan(20 * Math.sqrt(3));
});

test('nothing is drawn while nothing changes', async ({ page }) => {
  await page.waitForTimeout(500);
  const before = await page.evaluate(() => window.__pocketcad.frames());
  expect(before).toBeGreaterThan(0);
  await page.waitForTimeout(2000);
  expect(await page.evaluate(() => window.__pocketcad.frames())).toBe(before);
});

test('About links to the licences', async ({ page }) => {
  await page.getByRole('button', { name: 'About' }).click();
  const link = page.getByRole('link', { name: /Licences/ });
  const address = new URL((await link.getAttribute('href'))!, page.url()).href;
  const list = await page.request.get(address);
  expect(list.ok()).toBe(true);
  const files = [...(await list.text()).matchAll(/href="([^"]+\.txt)"/g)].map((m) => m[1]);
  expect(files).toHaveLength(8);
  for (const file of files) {
    const text = await (await page.request.get(new URL(file, address).href)).text();
    expect(text).toMatch(/MIT License|Permission is hereby granted, free of charge|Apache License/);
  }
});
