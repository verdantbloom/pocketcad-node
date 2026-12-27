import type { ArcEntity, LineEntity, SketchEntity, SketchFeature, Vec2 } from '../doc/types.ts';
import { signedArea, turn } from '../geom/polygon.ts';
import { arcVertices, circleVertices, pointsOf, SAME } from './curves.ts';

/** Why a sketch has no usable outline. `entity` is the id of something at the fault, if there is anything. */
export class ProfileError extends Error {
  readonly entity?: string;

  constructor(message: string, entity?: string) {
    super(message);
    this.name = 'ProfileError';
    this.entity = entity;
  }
}

export interface Loop {
  points: Vec2[];
  /** Entity that edge i, from point i to point i + 1, comes from. */
  sources: string[];
}

/** One piece of the solid part: an outline, counter-clockwise, and the holes right inside it, clockwise. */
export interface Region {
  outer: Loop;
  holes: Loop[];
}

type Open = LineEntity | ArcEntity;

const NAMES = { point: 'point', line: 'line', circle: 'circle', arc: 'arc' } as const;
const named = (e: SketchEntity) => `${NAMES[e.type]} "${e.id}"`;
const ends = (e: Open): [string, string] => (e.type === 'line' ? [e.a, e.b] : [e.start, e.end]);
const distance = (p: Vec2, q: Vec2) => Math.hypot(p[0] - q[0], p[1] - q[1]);

/** Finds the outlines of a valid sketch, or throws ProfileError. */
export function profile(sketch: Pick<SketchFeature, 'entities'>): Region[] {
  return nest(checkContact(loops(sketch.entities)));
}

/** Joins ends that share a point or lie together. Gives each end's node: the id of its first listed point. */
function nodes(entities: SketchEntity[], open: Open[], at: Map<string, Vec2>): Map<string, string> {
  const used = new Set(open.flatMap(ends));
  const listed = entities.filter((e) => used.has(e.id)).map((e) => e.id);
  const order = new Map(listed.map((id, i) => [id, i]));
  const parent = new Map(listed.map((id) => [id, id]));
  const top = (id: string): string => {
    let i = id;
    while (parent.get(i) !== i) i = parent.get(i)!;
    return i;
  };
  const byX = [...listed].sort((p, q) => at.get(p)![0] - at.get(q)![0]);
  for (let i = 0; i < byX.length; i++) {
    const p = at.get(byX[i])!;
    for (let j = i + 1; j < byX.length && at.get(byX[j])![0] - p[0] <= SAME; j++) {
      if (distance(p, at.get(byX[j])!) > SAME) continue;
      const [a, b] = [top(byX[i]), top(byX[j])];
      if (a === b) continue;
      if (order.get(a)! < order.get(b)!) parent.set(b, a);
      else parent.set(a, b);
    }
  }
  return new Map(listed.map((id) => [id, top(id)]));
}

function loops(entities: SketchEntity[]): Loop[] {
  const at = pointsOf(entities);
  const live = entities.filter((e) => e.type !== 'point' && !e.construction);
  const open = live.filter((e) => e.type === 'line' || e.type === 'arc');
  const node = nodes(entities, open, at);

  const meeting = new Map<string, Open[]>();
  for (const e of open) {
    const [a, b] = ends(e).map((p) => node.get(p)!);
    if (a === b) throw new ProfileError(`${named(e)} starts and ends at the same point`, e.id);
    for (const n of [a, b]) meeting.set(n, [...(meeting.get(n) ?? []), e]);
  }
  for (const [n, curves] of meeting) {
    if (curves.length === 1)
      throw new ProfileError(`the outline is open: nothing continues ${named(curves[0])} at point "${n}"`, n);
    if (curves.length > 2)
      throw new ProfileError(
        `the outline branches: ${curves.length} curves meet at point "${n}", ${named(curves[2])} is one of them`,
        n,
      );
  }

  const out: Loop[] = [];
  const left = new Set(open);
  for (const e of live) {
    if (e.type === 'circle') {
      const points = circleVertices(at.get(e.center)!, e.r, e.segments);
      out.push({ points, sources: points.map(() => e.id) });
      continue;
    }
    if (e.type === 'point' || !left.has(e)) continue;
    const loop: Loop = { points: [], sources: [] };
    const start = node.get(ends(e)[0])!;
    let here = start;
    let curve: Open = e;
    do {
      left.delete(curve);
      const [a, b] = ends(curve).map((p) => node.get(p)!);
      const [from, to] = [at.get(a)!, at.get(b)!];
      const path =
        curve.type === 'line' ? [from, to] : arcVertices(at.get(curve.center)!, from, to, curve.segments);
      if (here !== a) path.reverse();
      path.pop();
      loop.points.push(...path);
      loop.sources.push(...path.map(() => curve.id));
      here = here === a ? b : a;
      curve = meeting.get(here)!.find((c) => c !== curve)!;
    } while (here !== start);
    if (loop.points.length < 3) throw new ProfileError(`the loop through ${named(e)} has no area`, e.id);
    out.push(loop);
  }
  if (out.length === 0) throw new ProfileError('the sketch has no closed outline');
  return out;
}

function pointGap(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const along = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy);
  const t = Math.max(0, Math.min(1, along));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

function segmentGap(a: Vec2, b: Vec2, c: Vec2, d: Vec2): number {
  if (turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0) return 0;
  return Math.min(pointGap(a, c, d), pointGap(b, c, d), pointGap(c, a, b), pointGap(d, a, b));
}

/** Any two segments must stay apart, and neighbours in a loop must not fold back over each other. */
function checkContact(all: Loop[]): Loop[] {
  const edges = all.flatMap((loop, l) =>
    loop.points.map((a, i) => {
      const b = loop.points[(i + 1) % loop.points.length];
      if (distance(a, b) <= SAME)
        throw new ProfileError(`a piece of "${loop.sources[i]}" is too short`, loop.sources[i]);
      return { l, i, n: loop.points.length, a, b, source: loop.sources[i], low: Math.min(a[0], b[0]) };
    }),
  );
  // Sorted by left end, only edges that overlap in x are compared.
  edges.sort((p, q) => p.low - q.low);
  for (let s = 0; s < edges.length; s++) {
    const e = edges[s];
    const right = Math.max(e.a[0], e.b[0]) + SAME;
    for (let t = s + 1; t < edges.length && edges[t].low <= right; t++) {
      const f = edges[t];
      let gap: number;
      if (e.l === f.l && (e.i + 1) % e.n === f.i)
        gap = Math.min(pointGap(f.b, e.a, e.b), pointGap(e.a, f.a, f.b));
      else if (e.l === f.l && (f.i + 1) % e.n === e.i)
        gap = Math.min(pointGap(e.b, f.a, f.b), pointGap(f.a, e.a, e.b));
      else gap = segmentGap(e.a, e.b, f.a, f.b);
      if (gap <= SAME)
        throw new ProfileError(
          e.source === f.source
            ? `the outline crosses or touches itself at "${e.source}"`
            : `"${e.source}" and "${f.source}" cross or touch`,
          e.source,
        );
    }
  }
  return all;
}

function contains(loop: Loop, [x, y]: Vec2): boolean {
  const { points } = loop;
  let inside = false;
  points.forEach((a, i) => {
    const b = points[(i + 1) % points.length];
    if (a[1] > y !== b[1] > y && x < a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1])) inside = !inside;
  });
  return inside;
}

function reversed({ points, sources }: Loop): Loop {
  // Edge i of the reversed loop is edge n - 2 - i of this one.
  const n = points.length;
  return { points: [...points].reverse(), sources: sources.map((_, i) => sources[(2 * n - 2 - i) % n]) };
}

/** Even depth is solid, odd is a hole. */
function nest(all: Loop[]): Region[] {
  const around = all.map((loop) => all.filter((o) => o !== loop && contains(o, loop.points[0])));
  const wound = all.map((loop, i) => {
    const hole = around[i].length % 2 === 1;
    return signedArea(loop.points) < 0 === hole ? loop : reversed(loop);
  });
  return all.flatMap((loop, i) => {
    if (around[i].length % 2 === 1) return [];
    const inner = (j: number) => around[j].length === around[i].length + 1 && around[j].includes(loop);
    return [{ outer: wound[i], holes: wound.filter((_, j) => inner(j)) }];
  });
}
