import type { Vec2 } from '../../core/doc/types.ts';
import type { Picture } from '../../view/viewport.ts';

export type Point = { x: number; y: number };

export function toScreen(p: Picture, [x, y]: Vec2): Point {
  return {
    x: p.width / 2 + (x - p.centre[0]) * p.scale,
    y: p.height / 2 - (y - p.centre[1]) * p.scale,
  };
}

export function fromScreen(p: Picture, at: Point): Vec2 {
  return [p.centre[0] + (at.x - p.width / 2) / p.scale, p.centre[1] - (at.y - p.height / 2) / p.scale];
}

/** Distance of the grid lines: the smallest of 1, 2, 5, 10, ... that is at least 14 pixels wide. */
export function stepOf(p: Picture): number {
  const least = 14 / p.scale;
  const power = 10 ** Math.floor(Math.log10(least));
  const step = power * ([1, 2, 5].find((m) => m * power >= least) ?? 10);
  return Number(step.toPrecision(1));
}

/** The nearest whole multiple of the step, without binary noise such as 0.30000000000000004. */
export function onGrid(v: number, step: number): number {
  return Number((Math.round(v / step) * step).toPrecision(12)) + 0;
}
