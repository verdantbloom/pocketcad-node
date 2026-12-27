import * as fc from 'fast-check';
import { expect, test } from 'vitest';
import { parseDocument, serialiseDocument } from '../../src/core/doc/parse.ts';
import type { Vec2 } from '../../src/core/doc/types.ts';
import { closedProblem } from '../../src/core/geom/mesh.ts';
import { polygonProblem, signedArea, triangulate } from '../../src/core/geom/polygon.ts';
import { Evaluator } from '../../src/worker/eval/evaluator.ts';
import { createManifoldKernel } from '../../src/worker/kernel/manifold.ts';
import { doc, problems, raw } from '../helpers/doc.ts';

const evaluator = new Evaluator(await createManifoldKernel());

const size = fc.double({ min: 0.5, max: 50, noNaN: true });
const segments = fc.integer({ min: 3, max: 24 });
const primitive = fc.oneof(
  fc.record({ type: fc.constant('box'), x: size, y: size, z: size }),
  fc.record({ type: fc.constant('cylinder'), r: size, h: size, segments }),
  fc.record({ type: fc.constant('sphere'), r: size, segments }),
);
const vec = (limit: number) =>
  fc.tuple(
    ...([0, 0, 0].map(() => fc.double({ min: -limit, max: limit, noNaN: true })) as [
      fc.Arbitrary<number>,
      fc.Arbitrary<number>,
      fc.Arbitrary<number>,
    ]),
  );

function volumeOf(...features: unknown[]): number {
  const { result, diagnostics } = evaluator.evaluate(doc(...features));
  if (result) {
    expect(closedProblem(result.solid)).toBeUndefined();
    return result.volume;
  }
  expect(diagnostics.map((d) => d.code)).toEqual(['E_EMPTY_RESULT']);
  return 0;
}

test('saving and loading gives the same document, unknown fields included', () => {
  fc.assert(
    fc.property(fc.array(primitive, { minLength: 1, maxLength: 6 }), fc.jsonValue(), (shapes, unknown) => {
      const features = shapes.map((s, i) => ({ id: `f${i}`, ...s, mystery: unknown }));
      const d = parseDocument(JSON.stringify(raw(features, { extra: unknown })));
      const again = parseDocument(serialiseDocument(d));
      expect(again).toEqual(d);
      expect(serialiseDocument(again)).toBe(serialiseDocument(d));
    }),
  );
});

test('a broken number is always reported on its own feature', () => {
  const wrong = fc.constantFrom<unknown>(0, -1, null, '5', true, [], {});
  fc.assert(
    fc.property(
      fc.array(primitive, { minLength: 1, maxLength: 5 }),
      fc.nat(),
      fc.nat(),
      wrong,
      (shapes, which, field, value) => {
        const features = shapes.map((s, i) => ({ id: `f${i}`, ...s }) as Record<string, unknown>);
        const target = features[which % features.length];
        const names = Object.keys(target).filter((k) => k !== 'id' && k !== 'type');
        target[names[field % names.length]] = value;
        const error = problems(JSON.stringify(raw(features)));
        expect(error.diagnostics.map((d) => d.featureId)).toEqual([target.id]);
        expect(error.message).toContain(`"${target.id}"`);
      },
    ),
  );
});

test('any JSON at all is either accepted or refused with our own error', () => {
  fc.assert(
    fc.property(fc.jsonValue(), fc.jsonValue(), (a, b) => {
      problems(JSON.stringify(a));
      problems(JSON.stringify(raw([a, b], { root: b })));
    }),
  );
});

test('moving and turning keeps the volume', () => {
  fc.assert(
    fc.property(primitive, vec(100), vec(720), (shape, translate, rotate) => {
      const before = volumeOf({ id: 'a', ...shape });
      const after = volumeOf(
        { id: 'a', ...shape },
        { id: 't', type: 'transform', input: 'a', translate, rotate },
      );
      expect(Math.abs(after - before)).toBeLessThanOrEqual(1e-9 * before);
    }),
    { numRuns: 60 },
  );
});

test('union + intersection = A + B, and difference + intersection = A', () => {
  fc.assert(
    fc.property(primitive, primitive, vec(20), vec(180), (p, q, translate, rotate) => {
      const base = [
        { id: 'a', ...p },
        { id: 'q', ...q },
        { id: 'b', type: 'transform', input: 'q', translate, rotate },
      ];
      const op = (type: string) => volumeOf(...base, { id: 'r', type, inputs: ['a', 'b'] });
      const a = volumeOf(base[0]);
      const b = volumeOf(base[1]);
      const both = op('intersect');
      expect(Math.abs(op('union') + both - a - b)).toBeLessThanOrEqual(1e-8 * (a + b));
      expect(Math.abs(op('subtract') + both - a)).toBeLessThanOrEqual(1e-8 * (a + b));
    }),
    { numRuns: 100 },
  );
});

test('features that do not depend on each other can swap places', () => {
  fc.assert(
    fc.property(primitive, primitive, (p, q) => {
      const [a, b] = [
        { id: 'a', ...p },
        { id: 'b', ...q },
      ];
      const u = { id: 'u', type: 'union', inputs: ['a', 'b'] };
      expect(volumeOf(a, b, u)).toBe(volumeOf(b, a, u));
    }),
    { numRuns: 30 },
  );
});

test('star-shaped polygons of either winding extrude to area times height', () => {
  const radii = fc.array(fc.double({ min: 1, max: 40, noNaN: true }), { minLength: 3, maxLength: 60 });
  fc.assert(
    fc.property(radii, size, fc.boolean(), (rs, h, flip) => {
      const points = rs.map((r, i): Vec2 => {
        const angle = (2 * Math.PI * i) / rs.length;
        return [r * Math.cos(angle), r * Math.sin(angle)];
      });
      expect(polygonProblem(points)).toBeUndefined();
      const area = signedArea(points);
      const sum = triangulate(points).reduce((s, t) => s + signedArea(t.map((i) => points[i])), 0);
      expect(Math.abs(sum - area)).toBeLessThanOrEqual(1e-9 * area);
      if (flip) points.reverse();
      const v = volumeOf({ id: 'e', type: 'extrude', points, h });
      expect(Math.abs(v - area * h)).toBeLessThanOrEqual(1e-9 * area * h);
    }),
  );
});

test('an outline with holes in any place is cut into triangles that add up', () => {
  const ring = (cx: number, cy: number, radii: number[]) =>
    radii.map((r, i): Vec2 => {
      const angle = (2 * Math.PI * i) / radii.length;
      return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)];
    });
  const hole = fc.array(fc.double({ min: 0.5, max: 4.9, noNaN: true }), { minLength: 3, maxLength: 12 });
  fc.assert(
    fc.property(fc.array(fc.option(hole), { minLength: 1, maxLength: 16 }), (cells) => {
      // One hole at most in each cell of 10 by 10, so that they never meet.
      const outline: Vec2[] = [
        [0, 0],
        [40, 0],
        [40, 40],
        [0, 40],
      ];
      const holes = cells.flatMap((radii, i) =>
        radii ? [ring(5 + 10 * (i % 4), 5 + 10 * Math.floor(i / 4), radii).reverse()] : [],
      );
      const points = [...outline, ...holes.flat()];
      const triangles = triangulate(outline, holes);
      expect(triangles).toHaveLength(points.length + 2 * holes.length - 2);
      const areas = triangles.map((t) => signedArea(t.map((i) => points[i])));
      expect(Math.min(...areas)).toBeGreaterThan(0);
      const expected = 1600 + holes.reduce((sum, h) => sum + signedArea(h), 0);
      expect(areas.reduce((a, b) => a + b)).toBeCloseTo(expected, 8);
    }),
  );
});
