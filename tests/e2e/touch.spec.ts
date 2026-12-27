import { expect, test } from '@playwright/test';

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
