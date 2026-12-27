import type { SketchEntity, SketchFeature } from '../doc/types.ts';
import { SAME } from './curves.ts';
import { type Equation, equationsOf, Layout } from './equations.ts';
import { isKnown } from './forms.ts';
import { basisOf, dot, solveSymmetric, unitRows } from './linear.ts';

/** Limits of the shared format: a residual up to the first is met, one above the second is in conflict. */
export const SOLVED = 1e-8;
const CONFLICT = 1e-4;
/** What the solver aims for. */
const TARGET = 1e-13;

export interface Analysis {
  /** Largest residual at the stored coordinates. */
  worst: number;
  solved: boolean;
  /** Degrees of freedom. */
  dof: number;
  /** Constraints any one of which could go without setting anything free. */
  redundant: string[];
  /** Constraints the stored coordinates do not meet. */
  unmet: string[];
}

export type Solution =
  | { status: 'solved'; sketch: SketchFeature }
  /** `conflicting` may be empty: then the best answer misses by less than what counts as a conflict. */
  | { status: 'conflicting'; conflicting: string[] }
  /** The constraints can only be met by a line, circle or arc without size, whose id is given. */
  | { status: 'collapsed'; entity: string };

export interface SolveOptions {
  /** Points and circles that were just moved by hand. The others give way first. */
  held?: Iterable<string>;
  /** The sketch before that move, which tells on which side things are. */
  before?: SketchFeature;
}

/** A sketch with a constraint this app does not know must not be solved. */
export function hasUnknown(sketch: SketchFeature): boolean {
  return (sketch.constraints ?? []).some((k) => !isKnown(k.type));
}

/** Equations that share unknowns, directly or through others. Separate groups are solved separately. */
interface Group {
  equations: Equation[];
  columns: number[];
}

function groupsOf(equations: Equation[], n: number): Group[] {
  const parent = Array.from({ length: n }, (_, i) => i);
  const top = (i: number): number => {
    let t = i;
    while (parent[t] !== t) {
      parent[t] = parent[parent[t]];
      t = parent[t];
    }
    return t;
  };
  for (const { columns } of equations) for (const c of columns) parent[top(c)] = top(columns[0]);
  const groups = new Map<number, Group>();
  for (const e of equations) {
    const key = top(e.columns[0]);
    const group = groups.get(key) ?? { equations: [], columns: [] };
    groups.set(key, group);
    group.equations.push(e);
  }
  for (let c = 0; c < n; c++) groups.get(top(c))?.columns.push(c);
  return [...groups.values()];
}

const worstOf = (values: ArrayLike<number>): number => {
  let worst = 0;
  for (let i = 0; i < values.length; i++) worst = Math.max(worst, Math.abs(values[i]));
  return worst;
};

function residuals(group: Group, q: Float64Array): Float64Array {
  const scratch = new Float64Array(q.length);
  return Float64Array.from(group.equations, (e) => e.evaluate(q, scratch));
}

/**
 * Levenberg-Marquardt: changes the unknowns of one group in q until the sum of the squared residuals no
 * longer falls. Unknowns with a large `weight` move less. Returns the residuals at the end.
 */
function relax(group: Group, q: Float64Array, weight: Float64Array): Float64Array {
  const { equations, columns } = group;
  const n = columns.length;
  const place = new Map(columns.map((c, i) => [c, i]));
  const places = equations.map((e) => e.columns.map((c) => place.get(c)!));
  const g = new Float64Array(q.length);
  const normal = new Float64Array(n * n);
  const damped = new Float64Array(n * n);
  const down = new Float64Array(n);
  const step = new Float64Array(n);
  const trial = q.slice();
  let r = residuals(group, q);
  let cost = dot(r, r);
  let damping = 1e-3;

  for (let round = 0; round < 1000 && worstOf(r) > TARGET; round++) {
    normal.fill(0);
    down.fill(0);
    equations.forEach((e, i) => {
      for (const c of e.columns) g[c] = 0;
      e.evaluate(q, g);
      const at = places[i];
      e.columns.forEach((c, j) => {
        down[at[j]] -= g[c] * r[i];
        for (let k = 0; k <= j; k++) normal[at[j] * n + at[k]] += g[c] * g[e.columns[k]];
      });
    });

    let moved = false;
    while (damping < 1e12) {
      damped.set(normal);
      for (let i = 0; i < n; i++) damped[i * n + i] += damping * weight[columns[i]];
      step.set(down);
      if (solveSymmetric(damped, step, n)) {
        for (let i = 0; i < n; i++) trial[columns[i]] = q[columns[i]] + step[i];
        const next = residuals(group, trial);
        const nextCost = dot(next, next);
        if (nextCost < cost) {
          // Settled when the step is lost in rounding, or when almost nothing is gained by it any more.
          moved = worstOf(step) > 1e-14 && !(cost - nextCost <= 1e-15 * cost && worstOf(step) < 1e-10);
          for (const c of columns) q[c] = trial[c];
          r = next;
          cost = nextCost;
          damping = Math.max(damping / 20, 1e-11);
          break;
        }
      }
      // So close that the rest is rounding: do not search on.
      if (worstOf(r) < 1e-11) break;
      damping *= 10;
    }
    if (!moved) break;
  }
  return r;
}

/** Gives back coordinates that only rounding has changed, and round ones where round ones do as well. */
function tidy(group: Group, q: Float64Array, start: Float64Array): void {
  const limit = Math.max(1e-12, worstOf(residuals(group, q)));
  const accept = (change: (v: number, was: number) => number) => {
    const next = q.slice();
    for (const c of group.columns) next[c] = change(q[c], start[c]);
    if (worstOf(residuals(group, next)) > limit) return;
    for (const c of group.columns) q[c] = next[c];
  };
  accept((v, was) => (Math.abs(v - was) < 1e-10 ? was : v));
  accept((v, was) => (v === was || Math.abs(v) > 1e5 ? v : Math.round(v * 1e9) / 1e9 + 0));
}

/** The same sketch with the unknowns q written into its points and circles. */
function withUnknowns(sketch: SketchFeature, layout: Layout, q: Float64Array): SketchFeature {
  const entities = sketch.entities.map((e): SketchEntity => {
    const c = layout.column.get(e.id);
    if (c === undefined) return e;
    if (e.type === 'circle') return q[c] === e.r ? e : { ...e, r: q[c] };
    if (e.type !== 'point' || (q[c] === e.x && q[c + 1] === e.y)) return e;
    return { ...e, x: q[c], y: q[c + 1] };
  });
  return { ...sketch, entities };
}

/** Id of something that has shrunk to nothing. */
function collapsed(layout: Layout, q: Float64Array): string | undefined {
  const apart = (a: string, b: string) => {
    const [i, j] = [layout.column.get(a)!, layout.column.get(b)!];
    return Math.hypot(q[i] - q[j], q[i + 1] - q[j + 1]) > SAME;
  };
  for (const e of layout.entities.values()) {
    if (e.type === 'line' && !apart(e.a, e.b)) return e.id;
    if (e.type === 'circle' && !(q[layout.column.get(e.id)!] > SAME)) return e.id;
    if (e.type === 'arc' && !(apart(e.center, e.start) && apart(e.start, e.end))) return e.id;
  }
  return undefined;
}

/** Even spread of numbers in -0.5..0.5 that is the same every time. */
const scatter = (i: number) => (((i + 1) * 0.618033988749895) % 1) - 0.5;

/**
 * Moves the points and circles of a valid sketch as little as it can until every constraint is met. The sketch
 * handed in is never changed, and comes back as it is when there is nothing to do.
 */
export function solve(sketch: SketchFeature, options: SolveOptions = {}): Solution {
  if (hasUnknown(sketch)) throw new Error('This sketch has a constraint of an unknown type.');
  const layout = new Layout(sketch.entities);
  const { start } = layout;
  const from = options.before ? new Layout(options.before.entities).start : start;
  const equations = equationsOf(
    sketch.constraints ?? [],
    layout,
    from.length === start.length ? from : start,
  );
  const q = start.slice();
  const weight = new Float64Array(q.length).fill(1);
  for (const id of options.held ?? []) {
    const c = layout.column.get(id);
    if (c === undefined) continue;
    weight[c] = 1e4;
    if (layout.entities.get(id)?.type === 'point') weight[c + 1] = 1e4;
  }

  const conflicting = new Set<string>();
  let failed = false;
  for (const group of groupsOf(equations, q.length)) {
    if (worstOf(residuals(group, q)) <= SOLVED) continue;
    const settled = relax(group, q, weight);
    if (worstOf(settled) <= SOLVED || again(group)) {
      tidy(group, q, start);
      continue;
    }
    failed = true;
    group.equations.forEach((e, i) => {
      if (e.owner !== undefined && Math.abs(settled[i]) > CONFLICT) conflicting.add(e.owner);
    });
  }
  if (failed) return { status: 'conflicting', conflicting: [...conflicting] };
  const entity = collapsed(layout, q);
  if (entity !== undefined) return { status: 'collapsed', entity };
  if (q.every((v, i) => v === start[i])) return { status: 'solved', sketch };
  return { status: 'solved', sketch: withUnknowns(sketch, layout, q) };

  /**
   * A start where a residual is at an extreme, such as two lines at a right angle that should be parallel, has
   * no direction to go in. Tries again from beside it.
   */
  function again(group: Group): boolean {
    const own = group.columns.map((c) => start[c]);
    const size = Math.max(1, Math.max(...own) - Math.min(...own));
    for (const part of [1e-3, 0.03]) {
      const next = start.slice();
      group.columns.forEach((c, i) => {
        next[c] += (scatter(i) * part * size) / weight[c];
      });
      if (worstOf(relax(group, next, weight)) > SOLVED) continue;
      for (const c of group.columns) q[c] = next[c];
      return true;
    }
    return false;
  }
}

/** Degrees of freedom and what is redundant, at the stored coordinates. */
export function analyse(sketch: SketchFeature): Analysis {
  const layout = new Layout(sketch.entities);
  const q = layout.start;
  const equations = equationsOf(sketch.constraints ?? [], layout);
  const unmet = new Set<string>();
  /** Constraints with a row that something hangs on. Two rows of one constraint may be in different groups. */
  const needed = new Set<string>();
  let worst = 0;
  let rank = 0;
  for (const group of groupsOf(equations, q.length)) {
    const g = new Float64Array(q.length);
    const rows = group.equations.map((e) => {
      for (const c of group.columns) g[c] = 0;
      const r = Math.abs(e.evaluate(q, g));
      worst = Math.max(worst, r);
      if (r > SOLVED && e.owner !== undefined) unmet.add(e.owner);
      return Float64Array.from(group.columns, (c) => g[c]);
    });
    const basis = basisOf(unitRows(rows));
    rank += basis.length;
    const spare = new Set(basis.length < rows.length ? superfluous(group, rows, basis) : []);
    for (const { owner } of group.equations) if (owner !== undefined && !spare.has(owner)) needed.add(owner);
  }
  const solved = worst <= SOLVED;
  const active = (sketch.constraints ?? []).filter((k) => k.driving !== false && isKnown(k.type));
  const order = active.map((k) => k.id);
  return {
    worst,
    solved,
    dof: q.length - rank,
    redundant: solved ? order.filter((id) => !needed.has(id)) : [],
    unmet: order.filter((id) => unmet.has(id)),
  };
}

/** Constraints whose rows can all go without lowering the rank. */
function superfluous(group: Group, rows: Float64Array[], basis: Float64Array[]): string[] {
  const n = basis.length;
  const owners = new Set(group.equations.map((e) => e.owner).filter((id) => id !== undefined));
  const inBasis = rows.map((row) => {
    const length = Math.hypot(...row);
    return Float64Array.from(basis, (b) => (length < 1e-12 ? 0 : dot(row, b) / length));
  });
  const all = new Float64Array(n * n);
  const add = (m: Float64Array, row: Float64Array, sign: number) => {
    for (let i = 0; i < n; i++)
      if (row[i] !== 0) for (let j = 0; j <= i; j++) m[i * n + j] += sign * row[i] * row[j];
  };
  for (const row of inBasis) add(all, row, 1);
  return [...owners].filter((id) => {
    const isOwn = (_: unknown, i: number) => group.equations[i].owner === id;
    // Quick test first: without the rows, the squares must still be positive definite in the row space.
    const less = all.slice();
    for (const row of inBasis.filter(isOwn)) add(less, row, -1);
    if (!solveSymmetric(less, new Float64Array(n), n)) return false;
    const others = inBasis.filter((_, i) => group.equations[i].owner !== id);
    return basisOf(unitRows(others)).length === n;
  });
}
