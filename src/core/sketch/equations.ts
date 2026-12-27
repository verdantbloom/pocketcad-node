import type { SketchConstraint, SketchEntity } from '../doc/types.ts';
import { type ConstraintType, isKnown } from './forms.ts';

/**
 * One number that must become 0, as SPEC.md of the shared format defines it. `evaluate` returns it for the
 * unknowns q and adds its derivatives to g, which has one place per unknown.
 */
export interface Equation {
  /** Id of the constraint, or undefined for the equation every arc brings along. */
  owner?: string;
  /** The unknowns it depends on, each once. */
  columns: number[];
  evaluate(q: Float64Array, g: Float64Array): number;
}

type Evaluate = Equation['evaluate'];

/** Where the unknowns of each entity are: x and then y of a point, r of a circle. */
export class Layout {
  readonly entities = new Map<string, SketchEntity>();
  readonly column = new Map<string, number>();
  readonly start: Float64Array;

  constructor(entities: SketchEntity[]) {
    const q: number[] = [];
    for (const e of entities) {
      this.entities.set(e.id, e);
      if (e.type !== 'point' && e.type !== 'circle') continue;
      this.column.set(e.id, q.length);
      if (e.type === 'point') q.push(e.x, e.y);
      else q.push(e.r);
    }
    this.start = Float64Array.from(q);
  }
}

// Everything below adds `w` times the derivative of a measure to g, and returns the measure.
// A point is given by the column of its x.

/** |q - p|. Its direction is taken as +x when the two are in one place. */
function distance(q: Float64Array, g: Float64Array, from: number, to: number, w: number): number {
  const dx = q[to] - q[from];
  const dy = q[to + 1] - q[from + 1];
  const length = Math.hypot(dx, dy);
  const ux = length > 0 ? dx / length : 1;
  const uy = length > 0 ? dy / length : 0;
  g[to] += w * ux;
  g[to + 1] += w * uy;
  g[from] -= w * ux;
  g[from + 1] -= w * uy;
  return length;
}

/** How far p is to the left of the line from a to b. `py` allows a point made of two halves, see symmetric. */
function sideOf(q: Float64Array, g: Float64Array, ps: number[], a: number, b: number, w: number): number {
  const dx = q[b] - q[a];
  const dy = q[b + 1] - q[a + 1];
  const length = Math.max(Math.hypot(dx, dy), 1e-150);
  const [ux, uy] = [dx / length, dy / length];
  let rx = -q[a];
  let ry = -q[a + 1];
  for (const p of ps) {
    rx += q[p] / ps.length;
    ry += q[p + 1] / ps.length;
    g[p] -= (w * uy) / ps.length;
    g[p + 1] += (w * ux) / ps.length;
  }
  // The normal is (-uy, ux). Moving an end of the line moves the foot of p in proportion.
  const t = (ux * rx + uy * ry) / length;
  g[a] += w * uy * (1 - t);
  g[a + 1] -= w * ux * (1 - t);
  g[b] += w * uy * t;
  g[b + 1] -= w * ux * t;
  return ux * ry - uy * rx;
}

/** Direction of the vector from a to b. Returns its angle in radians. */
function heading(q: Float64Array, g: Float64Array, a: number, b: number, w: number): number {
  const dx = q[b] - q[a];
  const dy = q[b + 1] - q[a + 1];
  const square = Math.max(dx * dx + dy * dy, 1e-300);
  g[b] -= (w * dy) / square;
  g[b + 1] += (w * dx) / square;
  g[a] += (w * dy) / square;
  g[a + 1] -= (w * dx) / square;
  return Math.atan2(dy, dx);
}

type Pair = [number, number];

/** The angle from the first vector to the second, through `f` and its derivative. */
function betweenHeadings(
  one: Pair,
  two: Pair,
  f: (t: number) => number,
  slope: (t: number) => number,
): Evaluate {
  const at = (q: Float64Array, [a, b]: Pair) => Math.atan2(q[b + 1] - q[a + 1], q[b] - q[a]);
  return (q, g) => {
    const angle = at(q, two) - at(q, one);
    const w = slope(angle);
    heading(q, g, ...two, w);
    heading(q, g, ...one, -w);
    return f(angle);
  };
}

/** Brings an angle in radians into -pi..pi. */
function wrap(t: number): number {
  return t - 2 * Math.PI * Math.round(t / (2 * Math.PI));
}

/** The equations of a valid sketch. Sides are read from the coordinates in `from`, `fix` from `layout`. */
export function equationsOf(
  constraints: SketchConstraint[],
  layout: Layout,
  from: Float64Array = layout.start,
): Equation[] {
  const { entities, column, start } = layout;
  const nothing = new Float64Array(start.length);
  const out: Equation[] = [];

  const lineOf = (id: string): Pair => {
    const e = entities.get(id)!;
    if (e.type !== 'line') throw new Error('not a line');
    return [column.get(e.a)!, column.get(e.b)!];
  };
  const centreOf = (id: string): number => {
    const e = entities.get(id)!;
    if (e.type !== 'circle' && e.type !== 'arc') throw new Error('not a circle or arc');
    return column.get(e.center)!;
  };
  /** Adds w times the radius of a circle or an arc. */
  const radius = (id: string) => {
    const e = entities.get(id)!;
    if (e.type === 'arc') {
      const [c, s] = [column.get(e.center)!, column.get(e.start)!];
      return (q: Float64Array, g: Float64Array, w: number) => distance(q, g, c, s, w);
    }
    const r = column.get(id)!;
    return (q: Float64Array, g: Float64Array, w: number) => {
      g[r] += w;
      return q[r];
    };
  };
  const kind = (id: string) => entities.get(id)!.type;
  const value = (at: Float64Array, f: Evaluate) => f(at, nothing);

  const add = (owner: string | undefined, evaluate: Evaluate) => {
    // Which unknowns take part is found by asking once with a mark in every place.
    const touched = new Set<number>();
    const marks = new Proxy(new Float64Array(start.length), {
      set(target, key, v) {
        touched.add(Number(key));
        return Reflect.set(target, key, v, target);
      },
      get: (target, key) => Reflect.get(target, key, target),
    });
    evaluate(from, marks);
    out.push({ owner, columns: [...touched].sort((a, b) => a - b), evaluate });
  };

  for (const e of entities.values()) {
    if (e.type !== 'arc') continue;
    const [c, s, t] = [e.center, e.start, e.end].map((p) => column.get(p)!);
    add(undefined, (q, g) => distance(q, g, c, t, 1) - distance(q, g, c, s, -1));
  }

  for (const k of constraints) {
    if (k.driving === false || !isKnown(k.type)) continue;
    const { id, refs } = k;
    const v = k.value ?? 0;
    const [r0, r1, r2] = refs;
    /** Difference of one coordinate, less the value. */
    const along = (p: number, q0: number, axis: 0 | 1, less: number) =>
      add(id, (q, g) => {
        g[q0 + axis] += 1;
        g[p + axis] -= 1;
        return q[q0 + axis] - q[p + axis] - less;
      });
    /** One coordinate of m, less the mean of p and q. */
    const middle = (m: number, a: number, b: number) => {
      for (const axis of [0, 1])
        add(id, (q, g) => {
          g[m + axis] += 1;
          g[a + axis] -= 0.5;
          g[b + axis] -= 0.5;
          return q[m + axis] - (q[a + axis] + q[b + axis]) / 2;
        });
    };
    /** |s(p, L)| - (something), on the side where p is now. */
    const beside = (p: number, line: Pair, less: Evaluate) => {
      const sign = value(from, (q, g) => sideOf(q, g, [p], ...line, 0)) >= 0 ? 1 : -1;
      add(id, (q, g) => sign * sideOf(q, g, [p], ...line, sign) + less(q, g));
    };

    const build: Record<ConstraintType, () => void> = {
      coincident: () => {
        along(column.get(r0)!, column.get(r1)!, 0, 0);
        along(column.get(r0)!, column.get(r1)!, 1, 0);
      },
      point_on: () => {
        const p = column.get(r0)!;
        if (kind(r1) === 'line') add(id, (q, g) => sideOf(q, g, [p], ...lineOf(r1), 1));
        else {
          const [c, size] = [centreOf(r1), radius(r1)];
          add(id, (q, g) => distance(q, g, c, p, 1) - size(q, g, -1));
        }
      },
      horizontal: () => along(...endsOf(refs), 1, 0),
      vertical: () => along(...endsOf(refs), 0, 0),
      parallel: () => add(id, betweenHeadings(lineOf(r0), lineOf(r1), Math.sin, Math.cos)),
      perpendicular: () =>
        add(
          id,
          betweenHeadings(lineOf(r0), lineOf(r1), Math.cos, (t) => -Math.sin(t)),
        ),
      equal: () => {
        if (kind(r0) === 'line') {
          const [one, two] = [lineOf(r0), lineOf(r1)];
          add(id, (q, g) => distance(q, g, ...two, 1) - distance(q, g, ...one, -1));
        } else {
          const [one, two] = [radius(r0), radius(r1)];
          add(id, (q, g) => two(q, g, 1) - one(q, g, -1));
        }
      },
      tangent: () => {
        if (r2 !== undefined) {
          const p = column.get(r2)!;
          const out: Pair = [centreOf(r1), p];
          if (kind(r0) === 'line')
            add(
              id,
              betweenHeadings(lineOf(r0), out, Math.cos, (t) => -Math.sin(t)),
            );
          else add(id, betweenHeadings([centreOf(r0), p], out, Math.sin, Math.cos));
          return;
        }
        if (kind(r0) === 'line') {
          const size = radius(r1);
          beside(centreOf(r1), lineOf(r0), (q, g) => -size(q, g, -1));
          return;
        }
        const [c1, c2, one, two] = [centreOf(r0), centreOf(r1), radius(r0), radius(r1)];
        const measure = (s1: number, s2: number): Evaluate => {
          return (q, g) => distance(q, g, c1, c2, 1) - s1 * one(q, g, -s1) - s2 * two(q, g, -s2);
        };
        const outside = measure(1, 1);
        const larger = value(from, (q, g) => one(q, g, 0) - two(q, g, 0)) >= 0;
        const inside = larger ? measure(1, -1) : measure(-1, 1);
        add(id, Math.abs(value(from, outside)) <= Math.abs(value(from, inside)) ? outside : inside);
      },
      symmetric: () => {
        const [p, p2] = [column.get(r0)!, column.get(r1)!];
        if (kind(r2) === 'point') {
          middle(column.get(r2)!, p, p2);
          return;
        }
        const [a, b] = lineOf(r2);
        add(id, (q, g) => sideOf(q, g, [p, p2], a, b, 1));
        add(id, (q, g) => {
          // d . (p2 - p) / |d| is the length of that vector times the cosine of the angle between the two.
          const [dx, dy] = [q[b] - q[a], q[b + 1] - q[a + 1]];
          const size = Math.max(Math.hypot(dx, dy), 1e-150);
          const [ux, uy] = [dx / size, dy / size];
          const [vx, vy] = [q[p2] - q[p], q[p2 + 1] - q[p + 1]];
          g[p2] += ux;
          g[p2 + 1] += uy;
          g[p] -= ux;
          g[p + 1] -= uy;
          heading(q, g, a, b, ux * vy - uy * vx);
          return ux * vx + uy * vy;
        });
      },
      midpoint: () => middle(column.get(r0)!, ...lineOf(r1)),
      fix: () => {
        for (const axis of [0, 1]) {
          const c = column.get(r0)! + axis;
          add(id, (q, g) => {
            g[c] += 1;
            return q[c] - start[c];
          });
        }
      },
      distance: () => {
        const p = column.get(r0)!;
        if (kind(r1) === 'line') beside(p, lineOf(r1), () => -v);
        else add(id, (q, g) => distance(q, g, p, column.get(r1)!, 1) - v);
      },
      distance_x: () => along(column.get(r0)!, column.get(r1)!, 0, v),
      distance_y: () => along(column.get(r0)!, column.get(r1)!, 1, v),
      radius: () => {
        const size = radius(r0);
        add(id, (q, g) => size(q, g, 1) - v);
      },
      diameter: () => {
        const size = radius(r0);
        add(id, (q, g) => 2 * size(q, g, 2) - v);
      },
      angle: () => {
        const goal = (v * Math.PI) / 180;
        add(
          id,
          betweenHeadings(
            lineOf(r0),
            lineOf(r1),
            (t) => wrap(t - goal),
            () => 1,
          ),
        );
      },
    };
    build[k.type]();
  }
  return out;

  function endsOf(refs: string[]): Pair {
    return refs.length === 1 ? lineOf(refs[0]) : [column.get(refs[0])!, column.get(refs[1])!];
  }
}
