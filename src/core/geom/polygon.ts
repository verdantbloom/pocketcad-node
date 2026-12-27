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

/**
 * Splits a simple counter-clockwise polygon into triangles by cutting off ears. Points in the middle of a
 * straight side stay in the result, and no triangle has zero area.
 */
export function triangulate(points: Vec2[]): Vec3i[] {
  const ring = points.map((_, i) => i);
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
  for (const k of ring) {
    if (k === ia || k === ib || k === ic) continue;
    const p = points[k];
    if (turn(a, b, p) >= 0 && turn(b, c, p) >= 0 && turn(c, a, p) >= 0) return false;
  }
  return true;
}
