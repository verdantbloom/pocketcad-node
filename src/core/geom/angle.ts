/**
 * Sine and cosine in degrees, exact at multiples of 90. Math.sin(Math.PI) is not 0, and that error would
 * leave quarter turns slightly off axis.
 */
export function sinDeg(deg: number): number {
  const d = ((deg % 360) + 360) % 360;
  if (d % 90 === 0) return [0, 1, 0, -1][d / 90];
  return Math.sin((d * Math.PI) / 180);
}

export function cosDeg(deg: number): number {
  const d = ((deg % 360) + 360) % 360;
  if (d % 90 === 0) return [1, 0, -1, 0][d / 90];
  return Math.cos((d * Math.PI) / 180);
}
