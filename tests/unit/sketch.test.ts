import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import * as fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { fixturesFolder } from '../../cli/conformance.ts';
import { parseDocument, serialiseDocument } from '../../src/core/doc/parse.ts';
import type { SketchConstraint, SketchEntity, SketchFeature } from '../../src/core/doc/types.ts';
import {
  Drawing,
  drawArc,
  drawRectangle,
  flipArc,
  measure,
  moved,
  newSketch,
  refsFor,
  remove,
  withConstraint,
} from '../../src/core/sketch/edit.ts';
import { equationsOf, Layout } from '../../src/core/sketch/equations.ts';
import { CONSTRAINT_TYPES, formOf, isKnown } from '../../src/core/sketch/forms.ts';
import { ProfileError, profile } from '../../src/core/sketch/profile.ts';
import { analyse, SOLVED, solve } from '../../src/core/sketch/solver.ts';
import { doc, problems, raw } from '../helpers/doc.ts';

const point = (id: string, x: number, y: number): SketchEntity => ({ id, type: 'point', x, y });
const line = (id: string, a: string, b: string): SketchEntity => ({ id, type: 'line', a, b });
const sketch = (entities: SketchEntity[], constraints: SketchConstraint[] = []): SketchFeature => ({
  id: 's',
  type: 'sketch',
  plane: 'XY',
  entities,
  constraints,
});
const v2 = (s: object, ...more: object[]) =>
  JSON.stringify(raw([s, ...more], { version: 2, requires: ['sketch'] }));

const everything = (): SketchFeature => {
  const file = join(dirname(fixturesFolder()), 'cad-v2', 'every-constraint.pcad');
  return parseDocument(readFileSync(file, 'utf8')).features[0] as SketchFeature;
};

test('derivatives agree with small steps, for every type and form', () => {
  const s = everything();
  const forms = new Set((s.constraints ?? []).map((k) => `${k.type}/${k.refs.length}`));
  for (const type of CONSTRAINT_TYPES)
    for (const refs of formOf(type).refs) expect(forms).toContain(`${type}/${refs.length}`);

  const layout = new Layout(s.entities);
  for (const seed of [1, 2, 3]) {
    // Away from the solution, where nothing cancels by luck.
    const q = layout.start.map((v, i) => v + 0.7 * Math.sin(seed * 12.9898 * (i + 1)));
    for (const e of equationsOf(s.constraints ?? [], layout)) {
      const g = new Float64Array(q.length);
      e.evaluate(q, g);
      const h = 1e-6;
      for (let c = 0; c < q.length; c++) {
        const at = (d: number) => {
          const p = q.slice();
          p[c] += d;
          return e.evaluate(p, new Float64Array(q.length));
        };
        const slope = (at(h) - at(-h)) / (2 * h);
        expect(Math.abs(slope - g[c]), `${e.owner} by ${c}`).toBeLessThan(1e-7);
        if (!e.columns.includes(c)) expect(g[c]).toBe(0);
      }
    }
  }
});

describe('solver', () => {
  const box = drawRectangle(newSketch('s', 'XY', 0), { id: 'origin' }, { x: 40, y: 20 });
  const corner = box.entities[2].id;

  test('a rectangle from the origin has two degrees of freedom, and none with two sizes', () => {
    expect(analyse(box)).toMatchObject({ solved: true, dof: 2, redundant: [], unmet: [] });
    const d = new Drawing(box);
    d.constrain('distance', ['p1', 'p2'], 25);
    d.constrain('distance', ['origin', 'p1'], 50);
    const solution = solve(d.done());
    if (solution.status !== 'solved') throw new Error(solution.status);
    expect(analyse(solution.sketch)).toMatchObject({ dof: 0, redundant: [] });
    expect(solution.sketch.entities.slice(0, 4)).toMatchObject([
      { x: 0, y: 0 },
      { x: 50, y: 0 },
      { x: 50, y: 25 },
      { x: 0, y: 25 },
    ]);
  });

  test('what is dragged goes where it is put, and the rest follows', () => {
    const pulled = moved(box, new Map([[corner, [55, 33]]]));
    const solution = solve(pulled, { held: [corner], before: box });
    if (solution.status !== 'solved') throw new Error(solution.status);
    const at = new Map(solution.sketch.entities.flatMap((e) => (e.type === 'point' ? [[e.id, e]] : [])));
    expect(at.get('origin')).toMatchObject({ x: 0, y: 0 });
    expect(at.get(corner)!.x).toBeCloseTo(55, 2);
    expect(at.get('p2')!.x).toBeCloseTo(55, 2);
    expect(analyse(solution.sketch).worst).toBeLessThan(SOLVED);
  });

  test('two lines at a right angle can be made parallel, though the residual has no slope there', () => {
    const s = sketch(
      [
        point('a', 0, 0),
        point('b', 10, 0),
        point('c', 20, 0),
        point('d', 20, 10),
        line('l', 'a', 'b'),
        line('m', 'c', 'd'),
      ],
      [{ id: 'k', type: 'parallel', refs: ['l', 'm'] }],
    );
    const solution = solve(s);
    expect(solution.status).toBe('solved');
  });

  test('a line that would lose its length is reported, not stored', () => {
    const s = sketch(
      [point('a', 0, 0), point('b', 10, 0), line('l', 'a', 'b')],
      [
        { id: 'h', type: 'horizontal', refs: ['l'] },
        { id: 'v', type: 'vertical', refs: ['l'] },
      ],
    );
    expect(solve(s)).toEqual({ status: 'collapsed', entity: 'l' });
  });

  test('a sketch with an unknown constraint is not solved', () => {
    expect(() => solve(sketch([point('a', 0, 0)], [{ id: 'k', type: 'new', refs: [] }]))).toThrow();
  });

  test('far from the origin and very large or small', () => {
    for (const [scale, shift] of [
      [1, 1e5],
      [1e-2, 0],
      [1e4, 0],
    ]) {
      const s = drawRectangle(
        sketch([]),
        { x: shift, y: shift },
        { x: shift + 40 * scale, y: shift + 20 * scale },
      );
      const d = new Drawing(s);
      d.constrain('fix', ['p1']);
      d.constrain('distance', ['p1', 'p2'], 30 * scale);
      d.constrain('distance', ['p2', 'p3'], 30 * scale);
      const solution = solve(d.done());
      if (solution.status !== 'solved') throw new Error(`${scale} ${shift} ${JSON.stringify(solution)}`);
      expect(analyse(solution.sketch)).toMatchObject({ solved: true, dof: 0 });
    }
  });

  test('every constraint at once: moved points come back to a solution', () => {
    const s = everything();
    const start = analyse(s);
    expect(start.solved).toBe(true);
    fc.assert(
      fc.property(
        fc.array(fc.double({ min: -0.4, max: 0.4, noNaN: true }), { minLength: 80, maxLength: 80 }),
        (noise) => {
          let n = 0;
          const next = () => noise[n++];
          const entities = s.entities.map((e): SketchEntity => {
            if (e.type === 'circle') return { ...e, r: e.r + next() };
            return e.type === 'point' && e.id !== 'p1' ? { ...e, x: e.x + next(), y: e.y + next() } : e;
          });
          const solution = solve({ ...s, entities });
          if (solution.status !== 'solved') throw new Error(JSON.stringify(solution));
          const after = analyse(solution.sketch);
          expect(after.worst).toBeLessThanOrEqual(SOLVED);
          expect(after.dof).toBe(start.dof);
        },
      ),
      { numRuns: 60 },
    );
  });

  test('a long chain with many constraints is solved fast enough to drag', () => {
    const d = new Drawing(newSketch('s', 'XY', 0));
    let last = 'origin';
    for (let i = 1; i <= 100; i++) {
      const p = d.point({ x: 10 * Math.ceil(i / 2), y: 10 * Math.floor(i / 2) });
      const l = d.line(last, p);
      d.constrain(i % 2 ? 'horizontal' : 'vertical', [l]);
      if (i % 4 === 0) d.constrain('distance', [last, p], 10);
      last = p;
    }
    const s = d.done();
    const times = [1, 2, 3, 4, 5].map((i) => {
      const start = performance.now();
      const pulled = moved(s, new Map([[last, [500 + i, 500 + i]]]));
      expect(solve(pulled, { held: [last], before: s }).status).toBe('solved');
      return performance.now() - start;
    });
    // Generous: the machine may be busy.
    expect(Math.min(...times)).toBeLessThan(200);
  });
});

describe('profiles', () => {
  const reason = (s: SketchFeature) => {
    try {
      profile(s);
    } catch (e) {
      if (e instanceof ProfileError) return e.entity;
      throw e;
    }
    throw new Error('expected no profile');
  };

  test('a fault names an entity', () => {
    const open = [
      point('a', 0, 0),
      point('b', 9, 0),
      point('c', 9, 9),
      line('l', 'a', 'b'),
      line('m', 'b', 'c'),
    ];
    expect(['a', 'c']).toContain(reason(sketch(open)));
  });

  test('the outline is counter-clockwise and its edges know their lines, however they were drawn', () => {
    const corners = [point('a', 0, 0), point('b', 0, 9), point('c', 9, 9)];
    const s = sketch([...corners, line('ab', 'a', 'b'), line('cb', 'c', 'b'), line('ac', 'a', 'c')]);
    const [{ outer }] = profile(s);
    const edges = outer.points.map((p, i) => [p, outer.points[(i + 1) % 3], outer.sources[i]]);
    expect(edges).toHaveLength(3);
    for (const [p, q, source] of edges) {
      const ends = { ab: ['0,0', '0,9'], cb: ['0,9', '9,9'], ac: ['0,0', '9,9'] }[source as 'ab'];
      expect([String(p), String(q)].sort()).toEqual(ends);
    }
  });
});

describe('editing a sketch', () => {
  const base = drawRectangle(newSketch('s', 'XY', 0), { id: 'origin' }, { x: 40, y: 20 });

  test('deleting a line takes its constraint and its free points along, but not the fixed one', () => {
    const lines = base.entities.filter((e) => e.type === 'line').map((e) => e.id);
    expect(remove(base, [lines[0]]).constraints).toHaveLength(4);
    const empty = remove(base, lines);
    expect(empty).toEqual(newSketch('s', 'XY', 0));
  });

  test('deleting a point takes its lines', () => {
    const left = remove(base, ['p2']);
    expect(left.entities.filter((e) => e.type === 'line')).toHaveLength(2);
  });

  test('selected things are put in the order a constraint takes', () => {
    const [l1, l2] = base.entities.filter((e) => e.type === 'line').map((e) => e.id);
    expect(refsFor(base, 'point_on', [l1, 'p2'])).toEqual(['p2', l1]);
    expect(refsFor(base, 'angle', [l2, l1])).toEqual([l2, l1]);
    expect(refsFor(base, 'radius', [l1])).toBeUndefined();
    const round = drawArc(base, { x: 40, y: 30 }, { id: 'p2' }, { x: 50, y: 30 });
    const arc = round.entities.at(-1)!.id;
    expect(refsFor(round, 'tangent', [arc, l2])).toEqual([l2, arc, 'p2']);
  });

  test('an arc to an existing point is held to it, and flips to the other part', () => {
    const s = drawArc(base, { x: 40, y: 0 }, { id: 'p2' }, { id: 'origin' });
    expect(s.constraints?.at(-1)).toMatchObject({ type: 'coincident', refs: [expect.any(String), 'origin'] });
    parseDocument(v2(s, { id: 'pad', type: 'box', x: 1, y: 1, z: 1 }));
    const arc = s.entities.at(-1) as Extract<SketchEntity, { type: 'arc' }>;
    expect(flipArc(s, arc.id).entities.at(-1)).toMatchObject({ start: arc.end, end: arc.start });
  });

  test('measured values meet their own constraint', () => {
    const s = everything();
    for (const k of s.constraints ?? []) {
      if (!isKnown(k.type)) continue;
      const value = measure(s, k.type, k.refs);
      expect(value === undefined).toBe(formOf(k.type).value === undefined);
      if (value === undefined) continue;
      expect(analyse(withConstraint(s, k.id, { value, driving: true })).solved).toBe(true);
    }
  });
});

describe('sketches in a file', () => {
  const triangle = [point('a', 0, 0), point('b', 9, 0), point('c', 0, 9)];
  const good = {
    ...sketch([...triangle, line('l', 'a', 'b'), line('m', 'b', 'c'), line('n', 'c', 'a')]),
    constraints: [{ id: 'k', type: 'from-later', refs: 5, value: 'x', deep: [{}] }],
    more: 1,
  };

  test('unknown keys and constraint types are written back as they were', () => {
    const text = v2(good, { id: 'p', type: 'pad', sketch: 's', h: 1, label: 'x' });
    expect(JSON.parse(serialiseDocument(parseDocument(text)))).toEqual(JSON.parse(text));
  });

  test('every fault is reported on its feature and part', () => {
    const bad = {
      ...good,
      entities: [...good.entities, { ...point('q', 0, 0), x: 'no' }, line('r', 'a', 'gone')],
      constraints: [{ id: 'k', type: 'radius', refs: ['l'], value: 1 }],
    };
    const { diagnostics } = problems(v2(bad, { id: 'p', type: 'pad', sketch: 's', h: 1 }));
    expect(diagnostics.map((d) => [d.featureId, d.part])).toEqual([
      ['s', 'q'],
      ['s', 'r'],
      ['s', 'k'],
    ]);
  });

  test('version 1 knows no sketch', () => {
    expect(() => doc(good)).toThrow(/unknown feature type/);
  });
});
