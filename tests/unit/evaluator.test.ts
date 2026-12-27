import { beforeAll, describe, expect, test } from 'vitest';
import { withFields } from '../../src/core/doc/edit.ts';
import { parseDocument } from '../../src/core/doc/parse.ts';
import { closedProblem, volume } from '../../src/core/geom/mesh.ts';
import { displayMesh } from '../../src/worker/display.ts';
import { Evaluator } from '../../src/worker/eval/evaluator.ts';
import { writeStl } from '../../src/worker/io/stl.ts';
import { createManifoldKernel } from '../../src/worker/kernel/manifold.ts';
import type { Kernel } from '../../src/worker/kernel/port.ts';
import { doc, raw } from '../helpers/doc.ts';
import { readStl } from '../helpers/stl.ts';

let kernel: Kernel;
beforeAll(async () => {
  kernel = await createManifoldKernel();
});

const a = { id: 'a', type: 'box', x: 10, y: 10, z: 10 };
const plate = { id: 'p', type: 'box', x: 40, y: 30, z: 10 };
const drill = { id: 'c', type: 'cylinder', r: 5, h: 20, segments: 32 };
const down = { id: 'm', type: 'transform', input: 'c', translate: [0, 0, -5], rotate: [0, 0, 0] };
const hole = { id: 's', type: 'subtract', inputs: ['p', 'm'] };
const move = (id: string, input: string, translate: number[]) => ({
  id,
  type: 'transform',
  input,
  translate,
  rotate: [0, 0, 0],
});

describe('empty solids', () => {
  const features = [a, move('far', 'a', [50, 0, 0]), { id: 'none', type: 'intersect', inputs: ['a', 'far'] }];

  test('are allowed inside the tree', () => {
    const d = doc(...features, { id: 'u', type: 'union', inputs: ['none', 'a'] });
    const { result, diagnostics } = new Evaluator(kernel).evaluate(d);
    expect(diagnostics).toEqual([]);
    expect(result?.volume).toBeCloseTo(1000, 9);
  });

  test('can be moved and subtracted', () => {
    const d = doc(...features, move('n2', 'none', [1, 2, 3]), {
      id: 's',
      type: 'subtract',
      inputs: ['a', 'n2'],
    });
    expect(new Evaluator(kernel).evaluate(d).result?.volume).toBeCloseTo(1000, 9);
  });

  test('are an error at the root, also when a solid is cut away completely', () => {
    const d = doc(a, { ...a, id: 'b' }, { id: 's', type: 'subtract', inputs: ['a', 'b'] });
    const { result, diagnostics } = new Evaluator(kernel).evaluate(d);
    expect(result).toBeUndefined();
    expect(diagnostics).toMatchObject([{ code: 'E_EMPTY_RESULT', featureId: 's' }]);
  });
});

test.each(['union', 'subtract', 'intersect'])('%s of one input is that input', (type) => {
  const { result } = new Evaluator(kernel).evaluate(doc(a, { id: 'x', type, inputs: ['a'] }));
  expect(result?.volume).toBeCloseTo(1000, 9);
});

test('subtract takes away every tool', () => {
  const d = doc(a, move('l', 'a', [-8, 0, -1]), move('r', 'a', [8, 0, -1]), {
    id: 's',
    type: 'subtract',
    inputs: ['a', 'l', 'r'],
  });
  // Each tool covers 2 mm of x and the lower 9 mm of z.
  expect(new Evaluator(kernel).evaluate(d).result?.volume).toBeCloseTo(1000 - 2 * (2 * 10 * 9), 9);
});

test('features the root does not need are not evaluated', () => {
  const text = JSON.stringify(raw([a, { id: 'e', type: 'subtract', inputs: ['a'] }], { root: 'a' }));
  expect(new Evaluator(kernel).evaluate(parseDocument(text)).result?.volume).toBeCloseTo(1000, 9);
});

test('an edit recomputes only the changed feature and what is built on it', () => {
  const calls: string[] = [];
  let live = 0;
  const made = (name: string) => {
    calls.push(name);
    live++;
  };
  const spy: Kernel = {
    polyhedron: (s) => {
      made('polyhedron');
      return kernel.polyhedron(s);
    },
    transform: (s, m) => {
      made('transform');
      return kernel.transform(s, m);
    },
    boolean: (op, s) => {
      made(op);
      return kernel.boolean(op, s);
    },
    mesh: (s) => kernel.mesh(s),
    free: (s) => {
      live--;
      kernel.free(s);
    },
  };
  const evaluator = new Evaluator(spy);
  let d = doc(plate, drill, down, hole);
  evaluator.evaluate(d);
  expect(calls).toEqual(['polyhedron', 'polyhedron', 'transform', 'subtract']);
  calls.length = 0;
  evaluator.evaluate(d);
  expect(calls).toEqual([]);
  for (let r = 6; r < 12; r++) {
    calls.length = 0;
    d = withFields(d, 'c', { r });
    const v = evaluator.evaluate(d).result?.volume;
    expect(v).toBeCloseTo(12000 - 16 * r * r * Math.sin(Math.PI / 16) * 10, 6);
    expect(calls).toEqual(['polyhedron', 'transform', 'subtract']);
  }
  expect(live).toBe(4);
});

test('a kernel failure names the feature and blocks what is built on it', () => {
  const failing: Kernel = {
    ...kernel,
    polyhedron: (s) => kernel.polyhedron(s),
    transform: () => {
      throw new Error('boom');
    },
    boolean: (op, s) => kernel.boolean(op, s),
    mesh: (s) => kernel.mesh(s),
    free: (s) => kernel.free(s),
  };
  const { result, diagnostics, blocked } = new Evaluator(failing).evaluate(doc(plate, drill, down, hole));
  expect(result).toBeUndefined();
  expect(diagnostics).toMatchObject([{ code: 'E_KERNEL', featureId: 'm', message: 'Feature "m": boom' }]);
  expect(blocked).toEqual(['s']);
});

test('sizes near the limit of a double give an error, not a crash or a wrong number', () => {
  const { result, diagnostics } = new Evaluator(kernel).evaluate(doc({ ...a, x: 1e200, y: 1e200, z: 1e200 }));
  expect(result).toBeUndefined();
  expect(diagnostics[0].featureId).toBe('a');
});

test('face names survive a boolean', () => {
  const { result } = new Evaluator(kernel).evaluate(doc(plate, drill, down, hole));
  const names = new Set(result?.solid.facetNames.map((n) => n.replace(/^\d+\//, '')));
  expect(names).toEqual(new Set(['x-', 'x+', 'y-', 'y+', 'z-', 'z+', 'side']));
});

test('drawn edges of a plate with a hole', () => {
  const { result } = new Evaluator(kernel).evaluate(doc(plate, drill, down, hole));
  const { edges, positions } = displayMesh(result!.solid, result!.bbox);
  // 12 plate edges, and 32 each around the top, around the bottom, and down the wall of the hole.
  // Long plate edges may be split where the kernel put a vertex, so count length instead of pieces.
  let length = 0;
  for (let i = 0; i < edges.length; i += 6)
    length += Math.hypot(edges[i] - edges[i + 3], edges[i + 1] - edges[i + 4], edges[i + 2] - edges[i + 5]);
  const rim = 32 * 2 * 5 * Math.sin(Math.PI / 32);
  expect(length).toBeCloseTo(4 * (40 + 30 + 10) + 2 * rim + 32 * 10, 3);
  expect(positions.length).toBe(3 * result!.solid.triangles.length);
});

test('STL of a plate with a hole reads back as the same closed solid', () => {
  const { result } = new Evaluator(kernel).evaluate(doc(plate, drill, down, hole));
  const bytes = writeStl(result!.solid);
  const stl = readStl(bytes);
  expect(stl.header.startsWith('pocketcad')).toBe(true);
  expect(stl.count).toBe(result!.solid.triangles.length / 3);
  expect(closedProblem(stl.mesh)).toBeUndefined();
  expect(volume(stl.mesh)).toBeCloseTo(12000 - 16 * 25 * Math.sin(Math.PI / 16) * 10, 2);
  for (const n of stl.normals) expect(Math.hypot(...n)).toBeCloseTo(1, 5);
});

test('an open mesh is not written as STL', () => {
  const { result } = new Evaluator(kernel).evaluate(doc(a));
  const { positions, triangles } = result!.solid;
  expect(() => writeStl({ positions, triangles: triangles.slice(3) })).toThrow(/not closed/);
});

test('the steps of a round are not drawn as edges, but its borders are', () => {
  const edgesWith = (segments: number) => {
    const round = { id: 'r', type: 'round', input: 'a', at: 'top', r: 2, segments };
    const d = parseDocument(JSON.stringify(raw([a, round], { version: 2, requires: ['rims'] })));
    const { solid, bbox } = new Evaluator(kernel).evaluate(d).result!;
    return displayMesh(solid, bbox).edges.length / 6;
  };
  // 4 around each of the bottom, the start and the end of the round, 4 upright, and 4 mitres in steps.
  expect(edgesWith(4)).toBe(16 + 4 * 4);
  expect(edgesWith(8)).toBe(16 + 4 * 8);
});
