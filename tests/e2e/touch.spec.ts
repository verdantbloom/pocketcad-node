import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import type { PcadDocument } from '../../src/core/doc/types.ts';

// Real touch input goes through Chrome's own protocol, which Firefox does not offer.
test.skip(({ browserName }) => browserName !== 'chromium');
test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

test('phone: one finger turns, two fingers pinch and move, double tap fits', async ({ page, context }) => {
  await page.goto('./?test');
  await expect(page.getByTestId('volume')).toHaveText('8000');
  const touch = await context.newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...points: [number, number][]) =>
    touch.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: points.map(([x, y], id) => ({ x, y, id })),
    });
  const camera = () => page.evaluate(() => window.__pocketcad.camera());

  // The status bar has just got its numbers, which can change the height of the view and fit it again.
  await page.waitForTimeout(300);
  const start = await camera();
  await send('touchStart', [195, 350]);
  for (let i = 1; i <= 5; i++) await send('touchMove', [195 + 15 * i, 350]);
  await send('touchEnd');
  const turned = await camera();
  expect(turned.yaw).not.toBe(start.yaw);
  expect(turned.height).toBe(start.height);

  await send('touchStart', [150, 350]);
  await send('touchStart', [150, 350], [240, 350]);
  for (let i = 1; i <= 5; i++) await send('touchMove', [150 - 9 * i, 350], [240 + 9 * i, 350]);
  await send('touchEnd');
  const pinched = await camera();
  // The gap grew from 90 to 180 pixels, so half as much is visible.
  expect(pinched.height).toBeCloseTo(turned.height / 2, 6);
  expect(pinched.yaw).toBe(turned.yaw);

  await send('touchStart', [100, 350]);
  await send('touchStart', [100, 350], [200, 350]);
  for (let i = 1; i <= 5; i++) await send('touchMove', [100, 350 + 10 * i], [200, 350 + 10 * i]);
  await send('touchEnd');
  const moved = await camera();
  expect(moved.height).toBeCloseTo(pinched.height, 6);
  expect(moved.target).not.toEqual(pinched.target);

  for (let i = 0; i < 2; i++) {
    await send('touchStart', [20, 20]);
    await send('touchEnd');
  }
  await expect.poll(async () => (await camera()).height).toBeCloseTo(start.height, 6);
});

test('phone: the panels open over the view and a number can be edited', async ({ page }) => {
  await page.goto('./?test');
  await page.getByRole('button', { name: 'Properties' }).tap();
  await page.getByLabel('Size X').fill('10');
  await page.getByLabel('Size X').press('Enter');
  await expect(page.getByTestId('volume')).toHaveText('4000');
});

test('phone: a sketch is drawn, moved, constrained and padded with fingers', async ({ page, context }) => {
  const shot = async (name: string) => {
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `${name}.png`) });
  };
  await page.goto('./?test');
  await expect(page.getByTestId('volume')).toHaveText('8000');
  const touch = await context.newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...points: { x: number; y: number }[]) =>
    touch.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p, id) => ({ ...p, id })) });
  const at = async (x: number, y: number) => {
    const p = await page.evaluate(([x, y]) => window.__pocketcad.onScreen(x, y), [x, y]);
    if (!p) throw new Error('no sketch is open');
    return p;
  };
  const drag = async (from: [number, number], to: [number, number]) => {
    const [a, b] = [await at(...from), await at(...to)];
    await send('touchStart', a);
    for (let i = 1; i <= 6; i++)
      await send('touchMove', { x: a.x + ((b.x - a.x) * i) / 6, y: a.y + ((b.y - a.y) * i) / 6 });
    await send('touchEnd');
  };
  const tap = async (x: number, y: number) => {
    const p = await at(x, y);
    await page.touchscreen.tap(p.x, p.y);
  };
  const dof = (n: number) => expect(page.getByTestId('freedom')).toHaveAttribute('data-dof', String(n));
  const document = () => page.evaluate(() => window.__pocketcad.document()) as Promise<PcadDocument>;

  await page.getByRole('button', { name: 'Features' }).tap();
  await page.getByRole('button', { name: 'New sketch on XY' }).tap();
  await dof(0);
  await page.getByRole('button', { name: 'Rectangle', exact: true }).tap();
  await drag([0, 0], [30, 30]);
  await dof(2);

  // Two fingers move the drawing, whatever the tool, and draw nothing.
  const before = await document();
  const corner = await at(0, 0);
  await send('touchStart', { x: 100, y: 450 });
  await send('touchStart', { x: 100, y: 450 }, { x: 200, y: 450 });
  for (let i = 1; i <= 5; i++)
    await send('touchMove', { x: 100 + 6 * i, y: 450 }, { x: 200 + 6 * i, y: 450 });
  await send('touchEnd');
  await expect.poll(async () => (await at(0, 0)).x).toBeCloseTo(corner.x + 30, 1);
  expect(await document()).toEqual(before);

  // Chrome sometimes takes a tap right after a two-finger gesture for a part of it.
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: 'Select', exact: true }).tap();
  await expect(page.getByRole('button', { name: 'Select', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await drag([30, 30], [40, 20]);
  await dof(2);
  const moved = (await document()).features.at(-1)!;
  if (moved.type !== 'sketch') throw new Error('no sketch');
  const opposite = moved.entities[2];
  if (opposite.type !== 'point') throw new Error('no point');
  expect(opposite.x).toBeCloseTo(40, 1);
  expect(opposite.y).toBeCloseTo(20, 1);

  for (const [x, y, value] of [
    [20, 0, 45],
    [45, 10, 25],
  ]) {
    await tap(x, y);
    await page.getByRole('button', { name: 'Distance', exact: true }).tap();
    await page.getByTestId('drawing').getByRole('textbox').fill(String(value));
    await page.getByTestId('drawing').getByRole('textbox').press('Enter');
  }
  await dof(0);
  await tap(20, 0);
  await expect(page.getByRole('toolbar', { name: 'Add a constraint' })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('button', { name: 'Finish', exact: true })).toBeInViewport({ ratio: 1 });
  await shot('sketch-phone');
  await page.getByRole('button', { name: 'Finish', exact: true }).tap();
  await page.getByRole('button', { name: 'Pad', exact: true }).tap();
  await expect(page.getByTestId('volume')).toHaveText('11250');
  await page.getByRole('button', { name: 'Properties' }).tap();
  await expect(page.getByTestId('status')).toHaveAttribute('data-busy', 'false');
  await page.waitForTimeout(500);
  await shot('pad-phone');
});
