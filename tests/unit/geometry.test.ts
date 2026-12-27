import { describe, expect, test } from 'vitest';
import type { Vec2 } from '../../src/core/doc/types.ts';
import { transformMatrix } from '../../src/core/geom/matrix.ts';
import { bounds, closedProblem, volume } from '../../src/core/geom/mesh.ts';
import { polygonProblem, signedArea, triangulate } from '../../src/core/geom/polygon.ts';
import { prism, sphere } from '../../src/core/geom/primitives.ts';

const rad = Math.PI / 180;
const box = (x: number, y: number, z: number) => prism({ id: 'b', type: 'box', x, y, z });
const cylinder = (r: number, h: number, segments: number) =>
  prism({ id: 'c', type: 'cylinder', r, h, segments });
const extrude = (points: Vec2[], h: number) => prism({ id: 'e', type: 'extrude', points, h });
const L: Vec2[] = [
  [0, 0],
  [30, 0],
  [30, 10],
  [10, 10],
  [10, 20],
  [0, 20],
];

function near(actual: number, expected: number): void {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(1e-12 * Math.abs(expected));
}

describe('primitives match the formulas in the shared format', () => {
  test('box', () => {
    const b = box(10, 20, 30);
    expect(closedProblem(b)).toBeUndefined();
    near(volume(b), 6000);
    expect(bounds(b)).toEqual([
      [-5, -10, 0],
      [5, 10, 30],
    ]);
  });

  test.each([3, 4, 5, 7, 32, 1023, 1024])('cylinder with %i segments', (n) => {
    const c = cylinder(5, 12, n);
    expect(closedProblem(c)).toBeUndefined();
    near(volume(c), (n / 2) * 25 * Math.sin((360 / n) * rad) * 12);
  });

  test.each([3, 4, 5, 6, 7, 8, 9, 32, 33, 256])('sphere with %i segments', (n) => {
    const m = Math.ceil(n / 2);
    let sum = 0;
    for (let j = 0; j < m; j++) {
      const a0 = 10 * Math.sin((180 * j * rad) / m);
      const a1 = 10 * Math.sin((180 * (j + 1) * rad) / m);
      const h = 10 * (Math.cos((180 * j * rad) / m) - Math.cos((180 * (j + 1) * rad) / m));
      sum += h * (a0 * a0 + a0 * a1 + a1 * a1);
    }
    const s = sphere(10, n);
    expect(closedProblem(s)).toBeUndefined();
    expect(s.positions.length / 3).toBe(2 + n * (m - 1));
    near(volume(s), (n / 6) * Math.sin((360 / n) * rad) * sum);
  });

  test('extrude, both windings; side names follow the points as written', () => {
    for (const points of [L, [...L].reverse()]) {
      const e = extrude(points, 5);
      expect(closedProblem(e)).toBeUndefined();
      near(volume(e), 2000);
      for (let i = 0; i < points.length; i++) {
        const facet = e.facetNames.indexOf(`side:${i}`);
        const used = new Set<string>();
        e.facetOfTriangle.forEach((f, t) => {
          if (f !== facet) return;
          for (const v of e.triangles.subarray(3 * t, 3 * t + 3))
            used.add(`${e.positions[3 * v]},${e.positions[3 * v + 1]}`);
        });
        expect(used).toEqual(new Set([`${points[i]}`, `${points[(i + 1) % points.length]}`]));
      }
    }
  });
});

describe('polygons', () => {
  test('points in the middle of a side are allowed and keep every triangle solid', () => {
    const p: Vec2[] = [
      [0, 0],
      [5, 0],
      [10, 0],
      [10, 10],
      [5, 10],
      [0, 10],
      [0, 5],
    ];
    expect(polygonProblem(p)).toBeUndefined();
    const areas = triangulate(p).map((t) => signedArea(t.map((i) => p[i])));
    expect(Math.min(...areas)).toBeGreaterThan(0);
    near(
      areas.reduce((a, b) => a + b),
      100,
    );
  });

  test.each<[string, Vec2[], RegExp]>([
    [
      'spike',
      [
        [0, 0],
        [10, 0],
        [10, 5],
        [10, 2],
        [0, 2],
      ],
      /touches itself/,
    ],
    [
      'corner on another side',
      [
        [0, 0],
        [10, 0],
        [10, 10],
        [5, 0],
        [0, 10],
      ],
      /touches itself/,
    ],
    [
      'same corner twice',
      [
        [0, 0],
        [4, 0],
        [2, 2],
        [4, 4],
        [0, 4],
        [2, 2],
      ],
      /touches itself/,
    ],
    [
      'figure of eight',
      [
        [0, 0],
        [10, 10],
        [10, 0],
        [0, 10],
      ],
      /zero area/,
    ],
  ])('%s is refused', (_, points, message) => {
    expect(polygonProblem(points)).toMatch(message);
  });

  test('far from the origin', () => {
    const far = L.map(([x, y]): Vec2 => [x + 1e6, y - 1e6]);
    expect(polygonProblem(far)).toBeUndefined();
    near(signedArea(far), 400);
  });
});

test('rotation is X, then Y, then Z, counter-clockwise, then the move', () => {
  const m = transformMatrix([1, 2, 3], [90, 0, 90]);
  // +Y turns to +Z about X, and stays there about Z.
  expect([m[4], m[5], m[6]]).toEqual([0, 0, 1].map((v) => expect.closeTo(v, 15)));
  // +X is not moved by X, then turns to +Y about Z.
  expect([m[0], m[1], m[2]]).toEqual([0, 1, 0].map((v) => expect.closeTo(v, 15)));
  expect(m.slice(12)).toEqual([1, 2, 3, 1]);
});

test('an open mesh is noticed', () => {
  const b = box(1, 1, 1);
  expect(closedProblem({ ...b, triangles: b.triangles.slice(3) })).toMatch(/no opposite/);
  expect(
    closedProblem({ ...b, triangles: Uint32Array.of(...b.triangles, ...b.triangles.slice(0, 3)) }),
  ).toMatch(/twice/);
});

test('two closed shells that share an edge are not a closed mesh', () => {
  // Two tetrahedra on the edge 0-1: each of its directions is used twice.
  const tetra = (a: number, b: number, c: number, d: number) => [a, c, b, a, b, d, b, c, d, a, d, c];
  const mesh = (...t: number[]) => ({ positions: new Float64Array(18), triangles: Uint32Array.from(t) });
  expect(closedProblem(mesh(...tetra(0, 1, 2, 3)))).toBeUndefined();
  expect(closedProblem(mesh(...tetra(0, 1, 2, 3), ...tetra(0, 1, 4, 5)))).toMatch(/twice/);
});

test.each([0, 3, 7])('any single missing triangle is noticed (%i)', (t) => {
  const s = sphere(1, 5);
  const triangles = Uint32Array.from([...s.triangles].filter((_, i) => Math.floor(i / 3) !== t));
  expect(closedProblem({ ...s, triangles })).toMatch(/no opposite/);
});
