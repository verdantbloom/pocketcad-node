import type { Vec3 } from '../doc/types.ts';
import { cosDeg, sinDeg } from './angle.ts';

/** 4 by 4, column-major. */
export type Mat4 = [
  ...[number, number, number, number],
  ...[number, number, number, number],
  ...[number, number, number, number],
  ...[number, number, number, number],
];

/** p' = Rz * Ry * Rx * p + translate, angles in degrees about the fixed world axes. */
export function transformMatrix(translate: Vec3, rotate: Vec3): Mat4 {
  const [cx, cy, cz] = rotate.map(cosDeg);
  const [sx, sy, sz] = rotate.map(sinDeg);
  return [
    ...([cz * cy, sz * cy, -sy, 0] as const),
    ...([cz * sy * sx - sz * cx, sz * sy * sx + cz * cx, cy * sx, 0] as const),
    ...([cz * sy * cx + sz * sx, sz * sy * cx - cz * sx, cy * cx, 0] as const),
    ...([translate[0], translate[1], translate[2], 1] as const),
  ];
}
