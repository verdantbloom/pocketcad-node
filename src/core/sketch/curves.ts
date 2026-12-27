import type { PlaneName, SketchEntity, Vec2, Vec3 } from '../doc/types.ts';
import { cosDeg, sinDeg } from '../geom/angle.ts';

/** In millimetres: what is this close is the same place, everywhere in a sketch. */
export const SAME = 1e-6;

/** Where the sketch point (x, y) at height w along the normal is in the world. */
export function toWorld(plane: PlaneName, x: number, y: number, w: number): Vec3 {
  if (plane === 'XY') return [x, y, w];
  return plane === 'XZ' ? [x, -w, y] : [w, x, y];
}

export function pointsOf(entities: SketchEntity[]): Map<string, Vec2> {
  const at = new Map<string, Vec2>();
  for (const e of entities) if (e.type === 'point') at.set(e.id, [e.x, e.y]);
  return at;
}

export function circleVertices([cx, cy]: Vec2, r: number, segments: number): Vec2[] {
  return Array.from({ length: segments }, (_, k): Vec2 => {
    const angle = (360 * k) / segments;
    return [cx + r * cosDeg(angle), cy + r * sinDeg(angle)];
  });
}

/** From start to end, both exactly as given, always counter-clockwise. */
export function arcVertices(center: Vec2, start: Vec2, end: Vec2, segments: number): Vec2[] {
  const [cx, cy] = center;
  const r = Math.hypot(start[0] - cx, start[1] - cy);
  const from = Math.atan2(start[1] - cy, start[0] - cx);
  let sweep = Math.atan2(end[1] - cy, end[0] - cx) - from;
  if (sweep <= 0) sweep += 2 * Math.PI;
  const out: Vec2[] = [start];
  for (let k = 1; k < segments; k++) {
    const angle = from + (sweep * k) / segments;
    out.push([cx + r * Math.cos(angle), cy + r * Math.sin(angle)]);
  }
  out.push(end);
  return out;
}
