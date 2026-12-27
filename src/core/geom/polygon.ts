import type { Vec2 } from '../doc/types.ts';

const EPS = 2 ** -52;

/**
 * Sign of the turn a -> b -> c: 1 left, -1 right, 0 straight. Results smaller than the rounding error of
 * the calculation count as straight, so no caller ever acts on noise.
 */
export function turn(a: Vec2, b: Vec2, c: Vec2): number {
  const left = (b[0] - a[0]) * (c[1] - a[1]);
  const right = (b[1] - a[1]) * (c[0] - a[0]);
  const det = left - right;
  return Math.abs(det) <= 4 * EPS * (Math.abs(left) + Math.abs(right)) ? 0 : Math.sign(det);
}

/** Signed area: positive when the points run counter-clockwise. */
export function signedArea(points: Vec2[]): number {
  return shoelace(points).area;
}

function shoelace(points: Vec2[]): { area: number; noise: number } {
  const [ox, oy] = points[0];
  let sum = 0;
  let magnitude = 0;
  for (let i = 1; i + 1 < points.length; i++) {
    const left = (points[i][0] - ox) * (points[i + 1][1] - oy);
    const right = (points[i][1] - oy) * (points[i + 1][0] - ox);
    sum += left - right;
    magnitude += Math.abs(left) + Math.abs(right);
  }
  return { area: sum / 2, noise: 4 * EPS * magnitude };
}

function same(a: Vec2, b: Vec2): boolean {
  return a[0] === b[0] && a[1] === b[1];
}

/** For p already known to be on the line through a and b: is it between them (ends included)? */
function between(a: Vec2, b: Vec2, p: Vec2): boolean {
  return (
    p[0] >= Math.min(a[0], b[0]) &&
    p[0] <= Math.max(a[0], b[0]) &&
    p[1] >= Math.min(a[1], b[1]) &&
    p[1] <= Math.max(a[1], b[1])
  );
}

/** Do the closed segments ab and cd share any point? */
function segmentsMeet(a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean {
  const c1 = turn(a, b, c);
  const c2 = turn(a, b, d);
  const c3 = turn(c, d, a);
  const c4 = turn(c, d, b);
  if (c1 * c2 < 0 && c3 * c4 < 0) return true;
  return (
    (c1 === 0 && between(a, b, c)) ||
    (c2 === 0 && between(a, b, d)) ||
    (c3 === 0 && between(c, d, a)) ||
    (c4 === 0 && between(c, d, b))
  );
}

/** Says what stops the points from being a simple polygon, or returns undefined when nothing does. */
export function polygonProblem(points: Vec2[]): string | undefined {
  const n = points.length;
  if (n < 3) return `the polygon needs at least 3 points, it has ${n}`;
  for (let i = 0; i < n; i++) {
    if (!same(points[i], points[(i + 1) % n])) continue;
    return i === n - 1
      ? 'the last polygon point repeats the first; the polygon closes by itself, so remove it'
      : `polygon points ${i + 1} and ${i + 2} are the same`;
  }
  const { area, noise } = shoelace(points);
  if (!Number.isFinite(area)) return 'the polygon is too large';

  // Edge i runs from point i to point i+1. Sorted by left end, only edges that overlap in x are compared.
  const lo = (i: number) => Math.min(points[i][0], points[(i + 1) % n][0]);
  const hi = (i: number) => Math.max(points[i][0], points[(i + 1) % n][0]);
  const order = Array.from({ length: n }, (_, i) => i).sort((i, j) => lo(i) - lo(j));
  let crossing: string | undefined;
  for (let s = 0; s < n && !crossing; s++) {
    const i = order[s];
    for (let t = s + 1; t < n && lo(order[t]) <= hi(i); t++) {
      const j = order[t];
      if (!edgesConflict(points, i, j)) continue;
      const [p, q] = i < j ? [i, j] : [j, i];
      crossing = `the polygon crosses or touches itself (edge ${p + 1} and edge ${q + 1})`;
      break;
    }
  }
  if (Math.abs(area) <= noise) return 'the polygon has zero area';
  return crossing;
}

function edgesConflict(points: Vec2[], i: number, j: number): boolean {
  const n = points.length;
  const a = points[i];
  const b = points[(i + 1) % n];
  const c = points[j];
  const d = points[(j + 1) % n];
  // Neighbours share one point by design. They conflict only when the second folds back over the first.
  if ((i + 1) % n === j) return foldsBack(a, b, d);
  if ((j + 1) % n === i) return foldsBack(c, a, b);
  return segmentsMeet(a, b, c, d);
}

function foldsBack(a: Vec2, b: Vec2, c: Vec2): boolean {
  return turn(a, b, c) === 0 && (a[0] - b[0]) * (c[0] - b[0]) + (a[1] - b[1]) * (c[1] - b[1]) > 0;
}

/** Is the direction from ring corner b to p inside the corner a, b, c of a counter-clockwise ring? */
function inCorner(a: Vec2, b: Vec2, c: Vec2, p: Vec2): boolean {
  if (turn(a, b, c) > 0) return turn(b, p, a) > 0 && turn(p, b, c) > 0;
  return !(turn(b, p, c) >= 0 && turn(p, b, a) >= 0);
}

/**
 * Cuts the region from its outline to each hole, which leaves one ring that visits the ends of every cut
 * twice. Holes run clockwise. All loops are lists of indices into `points`.
 */
function joinHoles(points: Vec2[], outer: number[], holes: number[][]): number[] {
  const rightmost = (hole: number[]) =>
    hole.reduce((best, _, i) => (points[hole[i]][0] > points[hole[best]][0] ? i : best), 0);
  const waiting = holes
    .map((hole) => ({ hole, from: rightmost(hole) }))
    .sort((g, h) => points[h.hole[h.from]][0] - points[g.hole[g.from]][0]);
  let ring = outer;
  waiting.forEach(({ hole, from }, w) => {
    const m = points[hole[from]];
    const walls = [ring, ...waiting.slice(w).map((h) => h.hole)];
    const isFree = (p: Vec2) =>
      walls.every((wall) =>
        wall.every((v, i) => {
          const a = points[v];
          const b = points[wall[(i + 1) % wall.length]];
          if (same(a, m) || same(b, m) || same(a, p) || same(b, p)) return true;
          return !segmentsMeet(m, p, a, b);
        }),
      );
    const gap = (i: number) => Math.hypot(points[ring[i]][0] - m[0], points[ring[i]][1] - m[1]);
    const n = ring.length;
    const nearest = ring.map((_, i) => ({ i, gap: gap(i) })).sort((p, q) => p.gap - q.gap);
    const to = nearest.find(({ i }) => {
      const p = points[ring[i]];
      return inCorner(points[ring[(i + n - 1) % n]], p, points[ring[(i + 1) % n]], m) && isFree(p);
    })?.i;
    if (to === undefined) throw new Error('A hole could not be joined to its outline.');
    const around = [...hole.slice(from), ...hole.slice(0, from + 1)];
    ring = [...ring.slice(0, to + 1), ...around, ...ring.slice(to)];
  });
  return ring;
}

/**
 * Splits a simple counter-clockwise polygon into triangles by cutting off ears. Points in the middle of a
 * straight side stay in the result, and no triangle has zero area. `holes` are clockwise polygons inside it;
 * indices count through the outline first and then through each hole.
 */
export function triangulate(outline: Vec2[], holes: Vec2[][] = []): Vec3i[] {
  const points = [...outline, ...holes.flat()];
  let next = outline.length;
  const inner = holes.map((hole) => hole.map(() => next++));
  const ring = joinHoles(
    points,
    outline.map((_, i) => i),
    inner,
  );
  const out: Vec3i[] = [];
  let i = 0;
  let misses = 0;
  while (ring.length > 3) {
    const n = ring.length;
    i %= n;
    const a = ring[(i + n - 1) % n];
    const b = ring[i];
    const c = ring[(i + 1) % n];
    if (isEar(points, ring, a, b, c)) {
      out.push([a, b, c]);
      ring.splice(i, 1);
      misses = 0;
      // Stepping on from the cut spreads the triangles instead of fanning them all from one point.
      i++;
    } else {
      i++;
      if (++misses > n) throw new Error('The polygon could not be split into triangles.');
    }
  }
  if (turn(points[ring[0]], points[ring[1]], points[ring[2]]) <= 0)
    throw new Error('The polygon could not be split into triangles.');
  out.push([ring[0], ring[1], ring[2]]);
  return out;
}

type Vec3i = [number, number, number];

function isEar(points: Vec2[], ring: number[], ia: number, ib: number, ic: number): boolean {
  const a = points[ia];
  const b = points[ib];
  const c = points[ic];
  if (turn(a, b, c) <= 0) return false;
  const [left, right] = [Math.min(a[0], b[0], c[0]), Math.max(a[0], b[0], c[0])];
  const [low, high] = [Math.min(a[1], b[1], c[1]), Math.max(a[1], b[1], c[1])];
  for (const k of ring) {
    const p = points[k];
    if (p[0] < left || p[0] > right || p[1] < low || p[1] > high) continue;
    // Where the ring was cut open to reach a hole, a corner is there twice. Its twin is not in the way.
    if (same(p, a) || same(p, b) || same(p, c)) continue;
    if (turn(a, b, p) >= 0 && turn(b, c, p) >= 0 && turn(c, a, p) >= 0) return false;
  }
  return true;
}
