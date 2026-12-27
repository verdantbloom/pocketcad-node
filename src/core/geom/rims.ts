import type { Chain } from '../doc/rims.ts';
import type { PrismFeature, RimFeature, SketchFeature, Vec2 } from '../doc/types.ts';
import type { RimFault } from '../errors.ts';
import { SAME } from '../sketch/curves.ts';
import { contactOf, type Loop, loopsAround } from '../sketch/profile.ts';
import { cosDeg, sinDeg } from './angle.ts';
import type { FacetedSolid } from './mesh.ts';
import { type Level, loopsOf, outlineOf, stack } from './primitives.ts';

const TEXT: Record<RimFault['why'], (names: string) => string> = {
  lost: (names) => `${names} is not an edge of the outline`,
  taken: () => 'this outline already has a round or bevel at this end',
  wall: () => 'it does not fit, because no straight wall would be left',
  'runs-on': (names) => `the chosen edge ${names} runs straight on into one that is not chosen`,
  'used-up': (names) => `it does not fit, because nothing would be left of ${names}`,
  contact: (names) => `it does not fit, because the outline would cross or touch itself at ${names}`,
  passed: () => 'it does not fit, because one outline would move right past another',
};

/** Why the solid of a chain cannot be made. `rim` is the id of the round or bevel to blame. */
export class RimError extends Error {
  readonly rim: string;
  readonly fault: RimFault;

  constructor(rim: RimFeature, why: RimFault['why'], sides: string[] = []) {
    const different = [...new Set(sides)];
    super(TEXT[why](different.map((s) => `"${s}"`).join(' and ')));
    this.name = 'RimError';
    this.rim = rim.id;
    this.fault = { why, sides: different };
  }
}

/** One rim, ready to apply. */
interface Applied {
  rim: RimFeature;
  /** From the wall to the end: how far the edges move, and at which distance from the end. */
  steps: Vec2[];
  /** For each loop, which edges are chosen. */
  chosen: boolean[][];
}

/** One end of the prism with its rims. Heights count from the sketch plane. */
interface End {
  /** Where the prism ends. */
  limit: number;
  /** Where the rims count from: the limit, or the sketch plane for a mouth or foot. */
  start: number;
  /** 1 at the top, -1 at the bottom. */
  up: number;
  rims: Applied[];
}

function stepsOf(rim: RimFeature): Vec2[] {
  let steps: Vec2[];
  if (rim.type === 'bevel')
    steps = [
      [0, rim.d2 ?? rim.d],
      [rim.d, 0],
    ];
  else
    steps = Array.from({ length: rim.segments + 1 }, (_, k): Vec2 => {
      const angle = (90 * k) / rim.segments;
      return [rim.r * (1 - cosDeg(angle)), rim.r * (1 - sinDeg(angle))];
    });
  // Below a mouth and above a foot the solid gets wider instead.
  return rim.at === 'mouth' || rim.at === 'foot' ? steps.map(([x, y]) => [-x, y]) : steps;
}

/** All rims with the edges they are on. The names of all of them are checked before any size is. */
function applied(rims: RimFeature[], loops: Loop[]): Applied[] {
  const known = new Set(loops.flatMap((loop) => loop.sources));
  return rims.map((rim) => {
    const { sides, loops: whole } = rim;
    const lost = (sides ?? whole ?? []).filter((name) => !known.has(name));
    if (lost.length > 0) throw new RimError(rim, 'lost', lost);
    const chosen = loops.map(({ sources }) => {
      if (sides) return sources.map((s) => sides.includes(s));
      const all = !whole || sources.some((s) => whole.includes(s));
      return sources.map(() => all);
    });
    return { rim, steps: stepsOf(rim), chosen };
  });
}

/**
 * Two rims at one end may mean the same height and differ by rounding only, which would make a layer without
 * thickness. The later one then takes the number of the earlier one.
 */
function align(rims: Applied[]): void {
  const heights: number[] = [];
  for (const { steps } of rims) {
    const taken = new Set<number>();
    for (const step of steps) {
      const near = heights.find((y) => Math.abs(y - step[1]) <= 1e-9 && !taken.has(y));
      if (near !== undefined) step[1] = near;
      taken.add(step[1]);
    }
    heights.push(...taken);
  }
}

/** How far a rim moves its edges at a distance from its end. */
function insetAt(steps: Vec2[], away: number): number {
  const i = steps.findIndex(([, y]) => away >= y);
  // Past the end or the plane it stays as it is there.
  if (i < 0) return steps[steps.length - 1][0];
  const [x1, y1] = steps[i];
  if (away === y1) return x1;
  if (i === 0) return 0;
  const [x0, y0] = steps[i - 1];
  return x0 + ((x1 - x0) * (y0 - away)) / (y0 - y1);
}

const holds = (chosen: boolean[][], l: number) => chosen[l].includes(true);

/** The loops with the chosen edges moved to their left. A loop that nothing moves stays the same object. */
function moved(loops: Loop[], rims: Applied[], away: number): Loop[] {
  return loops.map((loop, l) => {
    const own = rims.find(({ chosen }) => holds(chosen, l));
    const inset = own ? insetAt(own.steps, away) : 0;
    if (!own || inset === 0) return loop;
    const insets = own.chosen[l].map((yes) => (yes ? inset : 0));
    return { points: cornersOf(loop.points, insets), sources: loop.sources };
  });
}

function directions(points: Vec2[]): Vec2[] {
  return points.map(([x, y], k) => {
    const [x1, y1] = points[(k + 1) % points.length];
    const length = Math.hypot(x1 - x, y1 - y);
    return [(x1 - x) / length, (y1 - y) / length];
  });
}

const cross = (u: Vec2, v: Vec2) => u[0] * v[1] - u[1] * v[0];
const dot = (u: Vec2, v: Vec2) => u[0] * v[0] + u[1] * v[1];

/** Each corner goes to where the moved lines of its two edges meet. */
function cornersOf(points: Vec2[], insets: number[]): Vec2[] {
  const n = points.length;
  const along = directions(points);
  return points.map(([x, y], k): Vec2 => {
    const before = (k + n - 1) % n;
    const [u, v, a, b] = [along[before], along[k], insets[before], insets[k]];
    if (a === b) {
      const t = a / (1 + dot(u, v));
      return [x - t * (u[1] + v[1]), y + t * (u[0] + v[0])];
    }
    const sine = cross(u, v);
    return [x + (a * v[0] - b * u[0]) / sine, y + (a * v[1] - b * u[1]) / sine];
  });
}

/** The widest section of an end must still be the same outline, only with moved edges. */
function checkWidest(loops: Loop[], rims: Applied[]): void {
  const ownerOf = (l: number) => rims.find(({ chosen }) => holds(chosen, l));
  const alongs = loops.map(({ points }) => directions(points));
  loops.forEach(({ sources }, l) => {
    const owner = ownerOf(l);
    if (!owner) return;
    const chosen = owner.chosen[l];
    alongs[l].forEach((v, k) => {
      const before = (k + sources.length - 1) % sources.length;
      if (chosen[before] !== chosen[k] && Math.abs(cross(alongs[l][before], v)) <= SAME)
        throw new RimError(owner.rim, 'runs-on', [sources[chosen[k] ? k : before]]);
    });
  });
  const wide = moved(loops, rims, 0);
  wide.forEach(({ points, sources }, l) => {
    const owner = ownerOf(l);
    if (!owner) return;
    alongs[l].forEach((u, k) => {
      const [p, q] = [points[k], points[(k + 1) % points.length]];
      const left = dot(u, [q[0] - p[0], q[1] - p[1]]);
      if (!(left > SAME && Number.isFinite(left))) throw new RimError(owner.rim, 'used-up', [sources[k]]);
    });
  });
  const blame = (...ls: number[]) => (ls.map(ownerOf).find((o) => o) ?? rims[rims.length - 1]).rim;
  const hit = contactOf(wide);
  if (hit) throw new RimError(blame(...hit.loops), 'contact', hit.sources);
  // Without contact, a loop can still have jumped over another one.
  const [was, now] = [loopsAround(loops), loopsAround(wide)];
  const passed = was.findIndex((list, i) => list.join() !== now[i].join());
  if (passed >= 0) throw new RimError(blame(passed), 'passed');
}

/** The sections at one end, from the lowest to the highest. */
function levelsOf({ limit, start, up, rims }: End, loops: Loop[]): Level[] {
  // Each height with the distance it was made from, so that no rounding comes in between.
  const heights = new Map([[limit, up * (start - limit)]]);
  for (const { steps } of rims) for (const [, y] of steps) heights.set(start - up * y, y);
  return [...heights].sort(([a], [b]) => a - b).map(([w, away]) => ({ w, loops: moved(loops, rims, away) }));
}

/**
 * The solid of a prism with its rims: one section at every level, joined by flat faces. Throws ProfileError when
 * the sketch has no closed outline, and RimError when a name is lost or a rim does not fit.
 */
export function rimmed({ prism, rims }: Chain, sketch?: SketchFeature): FacetedSolid {
  const outline = outlineOf(prism, sketch);
  const loops = loopsOf(outline);
  const all = applied(rims, loops);
  const endOf = (up: 1 | -1, limit: number, plain: string, atPlane: string): End => {
    const own = all.filter(({ rim }) => rim.at === plain || rim.at === atPlane);
    own.forEach(({ rim, chosen }, i) => {
      const twice = loops.some((_, l) => holds(chosen, l) && own.slice(0, i).some((o) => holds(o.chosen, l)));
      if (twice) throw new RimError(rim, 'taken');
    });
    align(own);
    return { limit, start: own[0]?.rim.at === atPlane ? 0 : limit, up, rims: own };
  };
  const bottom = endOf(-1, outline.low, 'bottom', 'foot');
  const top = endOf(1, outline.high, 'top', 'mouth');
  const [below, above] = [levelsOf(bottom, loops), levelsOf(top, loops)];
  if (!(above[0].w - below[below.length - 1].w > SAME)) throw new RimError(rims[rims.length - 1], 'wall');
  for (const end of [bottom, top]) if (end.rims.length > 0) checkWidest(loops, end.rims);

  return stack(outline, [...below, ...above], (l, k, layer) => {
    if (layer === below.length - 1) return undefined; // the straight wall in the middle
    const [end, lower, upper] =
      layer < below.length
        ? [bottom, below[layer], below[layer + 1]]
        : [top, above[layer - below.length], above[layer - below.length + 1]];
    // Past the plane of a mouth or foot the wall is straight again.
    if (lower.loops[l] === upper.loops[l]) return undefined;
    const beyond = end.start !== end.limit && (end.up > 0 ? lower.w >= end.start : upper.w <= end.start);
    return beyond ? undefined : end.rims.find(({ chosen }) => chosen[l][k])?.rim.id;
  });
}

/** The loops of a prism, for choosing: whether each is a hole, and the names of its different edges. */
export function edgeLoops(prism: PrismFeature, sketch?: SketchFeature): { hole: boolean; edges: string[] }[] {
  return outlineOf(prism, sketch).regions.flatMap(({ outer, holes }) =>
    [outer, ...holes].map((loop, i) => ({ hole: i > 0, edges: [...new Set(loop.sources)] })),
  );
}
