import type { LineEntity, SketchEntity, SketchFeature, Vec2 } from '../doc/types.ts';
import { pointsOf, SAME } from './curves.ts';
import { Drawing } from './edit.ts';
import { analyse, hasUnknown } from './solver.ts';
import { endIds } from './validate.ts';

/** Rounds or bevels the corner of two lines. `d` is along the first line, `d2` along the second. */
export type CornerOperation = { lines: [string, string] } & (
  | { type: 'fillet'; r: number; segments: number }
  | { type: 'chamfer'; d: number; d2?: number }
);

/** Why a corner cannot be done, as the shared format lists the reasons. */
export type CornerRefusal = 'locked' | 'unsolved' | 'corner' | 'angle' | 'size' | 'tangent';

const LEAST_SINE = Math.sin(Math.PI / 180);

/** Points held in one place by a driving `coincident` between the two of them. */
function joinedPairs(sketch: SketchFeature): Set<string> {
  const held = (sketch.constraints ?? []).filter((k) => k.type === 'coincident' && k.driving !== false);
  return new Set(held.flatMap(({ refs: [p, q] }) => [`${p} ${q}`, `${q} ${p}`]));
}

const outlineCurves = (sketch: SketchFeature) => sketch.entities.filter((e) => !e.construction);

/**
 * The two curves a selection asks to round or bevel: two lines, or a point where curves of the outline
 * meet. Whether it can be done is for `cutCorner` to say.
 */
export function cornerAt(sketch: SketchFeature, selected: string[]): [string, string] | undefined {
  const [one, two] = selected.map((id) => sketch.entities.find((e) => e.id === id));
  if (selected.length === 2)
    return one?.type === 'line' && two?.type === 'line' ? [one.id, two.id] : undefined;
  if (selected.length !== 1 || one?.type !== 'point') return undefined;
  const joined = joinedPairs(sketch);
  const here = (id: string) => id === one.id || joined.has(`${id} ${one.id}`);
  const [a, b] = outlineCurves(sketch).filter((e) => endIds(e).some(here));
  return a && b ? [a.id, b.id] : undefined;
}

/** Makes ordinary points, curves and constraints. No old point moves, and the freedom stays the same. */
export function cutCorner(
  sketch: SketchFeature,
  operation: CornerOperation,
): { sketch: SketchFeature } | { refused: CornerRefusal } {
  if (hasUnknown(sketch)) return { refused: 'locked' };
  if (!analyse(sketch).solved) return { refused: 'unsolved' };

  const lines = operation.lines.map((id) => sketch.entities.find((e) => e.id === id));
  const isSide = (e?: SketchEntity): e is LineEntity => e?.type === 'line' && !e.construction;
  const [l1, l2] = lines;
  if (!isSide(l1) || !isSide(l2) || l1 === l2) return { refused: 'corner' };
  const joined = joinedPairs(sketch);
  const shared = endIds(l1).flatMap((p) =>
    endIds(l2).flatMap((q) => (p === q || joined.has(`${p} ${q}`) ? [[p, q] as const] : [])),
  );
  if (shared.length !== 1) return { refused: 'corner' };
  const [[e1, e2]] = shared;
  const meeting = outlineCurves(sketch).flatMap(endIds);
  if (meeting.filter((p) => p === e1 || p === e2).length !== 2) return { refused: 'corner' };

  const at = pointsOf(sketch.entities);
  const from = (line: LineEntity, end: string) => {
    const [p, q] = [at.get(end)!, at.get(line.a === end ? line.b : line.a)!];
    const length = Math.hypot(q[0] - p[0], q[1] - p[1]);
    return { length, u: [(q[0] - p[0]) / length, (q[1] - p[1]) / length] as Vec2 };
  };
  const [one, two] = [from(l1, e1), from(l2, e2)];
  const sine = one.u[0] * two.u[1] - one.u[1] * two.u[0];
  if (Math.abs(sine) < LEAST_SINE) return { refused: 'angle' };

  const cosine = one.u[0] * two.u[0] + one.u[1] * two.u[1];
  const round = operation.type === 'fillet';
  const [t1, t2] = round
    ? [0, 0].fill((operation.r * (1 + cosine)) / Math.abs(sine))
    : [operation.d, operation.d2 ?? operation.d];
  const sizes = [round ? operation.r : t1, t1, t2, one.length - t1, two.length - t2];
  if (!sizes.every((v) => v > SAME)) return { refused: 'size' };
  const atJoint = (sketch.constraints ?? []).some(
    ({ type, refs: [a, b, p] }) =>
      type === 'tangent' && (p === e1 || p === e2) && [a, b].some((id) => id === l1.id || id === l2.id),
  );
  if (atJoint) return { refused: 'tangent' };

  const d = new Drawing(sketch);
  const [cx, cy] = at.get(e1)!;
  const along = (t: number, [x, y]: Vec2) => ({ x: cx + t * x, y: cy + t * y });
  const [q1, q2] = [along(t1, one.u), along(t2, two.u)];
  const [p1, p2] = [d.point(q1), d.point(q2)];
  for (const line of [l1, l2]) d.keepFullSide(line);
  d.moveEnd(l1.id, e1, p1);
  d.moveEnd(l2.id, e2, p2);
  d.constrain('point_on', [e1, l1.id]);
  d.constrain('point_on', [e2, l2.id]);
  if (round) {
    const { r, segments } = operation;
    // The centre is square to the first line at its new end, on the side of the second line.
    const inward = Math.sign(sine) * r;
    const centre = d.point({ x: q1.x - inward * one.u[1], y: q1.y + inward * one.u[0] });
    const [start, end] = sine < 0 ? [p1, p2] : [p2, p1];
    const arc = d.arc(centre, start, end, false, segments);
    d.constrain('tangent', [l1.id, arc, p1]);
    d.constrain('tangent', [l2.id, arc, p2]);
    d.constrain('radius', [arc], r);
  } else {
    d.line(p1, p2);
    d.constrain('distance', [e1, p1], t1);
    d.constrain('distance', [e2, p2], t2);
  }
  return { sketch: d.done() };
}
