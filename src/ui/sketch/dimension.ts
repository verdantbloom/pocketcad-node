import type { SketchConstraint, SketchFeature } from '../../core/doc/types.ts';
import { measure, placeOf } from '../../core/sketch/edit.ts';
import { formOf, isKnown } from '../../core/sketch/forms.ts';
import type { Picture } from '../../view/viewport.ts';
import { type Point, toScreen } from './screen.ts';

export interface DimensionShape {
  /** Thin lines, on the screen. */
  lines: [Point, Point][];
  label: Point;
}

const AWAY = 28;
const FULL = 2 * Math.PI;
const mid = (p: Point, q: Point): Point => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });

/** Where to draw a dimension. `level` counts those on the same entities, so that they do not cover each other. */
export function shapeOf(
  s: SketchFeature,
  k: SketchConstraint,
  picture: Picture,
  level: number,
): DimensionShape | undefined {
  if (!isKnown(k.type) || !formOf(k.type).value) return undefined;
  const at = (id: string) => toScreen(picture, placeOf(s, { id }));
  const entity = (id: string) => s.entities.find((e) => e.id === id)!;
  const line = (id: string): [Point, Point] => {
    const e = entity(id);
    if (e.type !== 'line') throw new Error('not a line');
    return [at(e.a), at(e.b)];
  };

  if (k.type === 'radius' || k.type === 'diameter') {
    const e = entity(k.refs[0]);
    if (e.type !== 'circle' && e.type !== 'arc') return undefined;
    const c = at(e.center);
    const r = measure(s, 'radius', k.refs)! * picture.scale;
    let angle = -0.7 - 0.6 * level;
    if (e.type === 'arc') {
      const [from, to] = [at(e.start), at(e.end)].map((p) => Math.atan2(p.y - c.y, p.x - c.x));
      // On the screen y goes down, so the arc runs from its start to smaller angles.
      angle = from - ((from - to + FULL) % FULL) / 2;
    }
    const out = (d: number) => ({ x: c.x + d * Math.cos(angle), y: c.y + d * Math.sin(angle) });
    return { lines: [[k.type === 'radius' ? c : out(-r), out(r + 14)]], label: out(r + 30) };
  }
  if (k.type === 'angle') {
    const [m, n] = k.refs.map((id) => mid(...line(id)));
    return { lines: [[m, n]], label: mid(m, n) };
  }
  const p = at(k.refs[0]);
  if (entity(k.refs[1]).type === 'line') {
    const [a, b] = line(k.refs[1]);
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1);
    const foot = { x: a.x + t * dx, y: a.y + t * dy };
    return { lines: [[p, foot]], label: mid(p, foot) };
  }

  const q = at(k.refs[1]);
  const m = mid(p, q);
  // Beside the drawing, not in it: on the side away from its middle.
  const points = s.entities.flatMap((e) => (e.type === 'point' ? [at(e.id)] : []));
  const middle = {
    x: points.reduce((sum, r) => sum + r.x, 0) / points.length,
    y: points.reduce((sum, r) => sum + r.y, 0) / points.length,
  };
  const away = AWAY * (1 + level);
  let ends: [Point, Point];
  if (k.type === 'distance_x') {
    const y = m.y < middle.y ? Math.min(p.y, q.y) - away : Math.max(p.y, q.y) + away;
    ends = [
      { x: p.x, y },
      { x: q.x, y },
    ];
  } else if (k.type === 'distance_y') {
    const x = m.x < middle.x ? Math.min(p.x, q.x) - away : Math.max(p.x, q.x) + away;
    ends = [
      { x, y: p.y },
      { x, y: q.y },
    ];
  } else {
    const length = Math.hypot(q.x - p.x, q.y - p.y) || 1;
    let [nx, ny] = [-(q.y - p.y) / length, (q.x - p.x) / length];
    if ((m.x - middle.x) * nx + (m.y - middle.y) * ny < 0) [nx, ny] = [-nx, -ny];
    ends = [
      { x: p.x + nx * away, y: p.y + ny * away },
      { x: q.x + nx * away, y: q.y + ny * away },
    ];
  }
  return { lines: [[p, ends[0]], [q, ends[1]], ends], label: mid(...ends) };
}
