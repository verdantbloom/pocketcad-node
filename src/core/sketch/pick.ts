import type { SketchEntity, SketchFeature, Vec2, Vec3 } from '../doc/types.ts';
import type { Box3 } from '../geom/mesh.ts';
import { arcVertices, circleVertices, pointsOf, toWorld } from './curves.ts';

/** The straight pieces an entity is made of. A circle comes back to its first point. */
export function polylineOf(e: SketchEntity, at: Map<string, Vec2>): Vec2[] {
  if (e.type === 'point') return [at.get(e.id)!];
  if (e.type === 'line') return [at.get(e.a)!, at.get(e.b)!];
  if (e.type === 'arc') return arcVertices(at.get(e.center)!, at.get(e.start)!, at.get(e.end)!, e.segments);
  const ring = circleVertices(at.get(e.center)!, e.r, e.segments);
  return [...ring, ring[0]];
}

function distanceTo(p: Vec2, line: Vec2[]): number {
  if (line.length === 1) return Math.hypot(p[0] - line[0][0], p[1] - line[0][1]);
  let least = Infinity;
  for (let i = 1; i < line.length; i++) {
    const [[ax, ay], [bx, by]] = [line[i - 1], line[i]];
    const [dx, dy] = [bx - ax, by - ay];
    const t = ((p[0] - ax) * dx + (p[1] - ay) * dy) / (dx * dx + dy * dy || 1);
    const u = Math.max(0, Math.min(1, t));
    least = Math.min(least, Math.hypot(p[0] - ax - u * dx, p[1] - ay - u * dy));
  }
  return least;
}

/**
 * Ids of what is within `reach` millimetres of p, nearest first. When a point is, only points are given,
 * because the curves that end there are always as near.
 */
export function entitiesAt(sketch: SketchFeature, p: Vec2, reach: number): string[] {
  const at = pointsOf(sketch.entities);
  const near = sketch.entities
    .map((e) => ({ e, gap: distanceTo(p, polylineOf(e, at)) }))
    .filter(({ gap }) => gap <= reach)
    .sort((a, b) => a.gap - b.gap);
  const points = near.filter(({ e }) => e.type === 'point');
  return (points.length > 0 ? points : near).map(({ e }) => e.id);
}

/** Box around a sketch in the world, never smaller than `least` millimetres across. */
export function boundsOf(sketch: SketchFeature, least: number): Box3 {
  const at = pointsOf(sketch.entities);
  const points = sketch.entities.flatMap((e) => polylineOf(e, at));
  if (points.length === 0) points.push([0, 0]);
  const range = (k: 0 | 1) => {
    let [low, high] = [Infinity, -Infinity];
    for (const p of points) [low, high] = [Math.min(low, p[k]), Math.max(high, p[k])];
    const more = Math.max(0, least - (high - low)) / 2;
    return [low - more, high + more];
  };
  const [[x0, x1], [y0, y1]] = [range(0), range(1)];
  const w = sketch.offset ?? 0;
  const [a, b] = [toWorld(sketch.plane, x0, y0, w), toWorld(sketch.plane, x1, y1, w)];
  return [a.map((v, k) => Math.min(v, b[k])) as Vec3, a.map((v, k) => Math.max(v, b[k])) as Vec3];
}
