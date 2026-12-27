import { beforeAll, describe, expect, test } from 'vitest';
import { addPad, addRim, findFeature, rimBase, withFields, withoutFeature } from '../../src/core/doc/edit.ts';
import { parseDocument, serialiseDocument } from '../../src/core/doc/parse.ts';
import { partsOf } from '../../src/core/doc/rims.ts';
import type { PcadDocument, SketchFeature } from '../../src/core/doc/types.ts';
import { closedProblem } from '../../src/core/geom/mesh.ts';
import { edgeLoops } from '../../src/core/geom/rims.ts';
import { cornerAt, cutCorner } from '../../src/core/sketch/corner.ts';
import { drawRectangle, newSketch } from '../../src/core/sketch/edit.ts';
import { Evaluator } from '../../src/worker/eval/evaluator.ts';
import { createManifoldKernel } from '../../src/worker/kernel/manifold.ts';
import type { Kernel } from '../../src/worker/kernel/port.ts';
import { doc, raw } from '../helpers/doc.ts';

let kernel: Kernel;
beforeAll(async () => {
  kernel = await createManifoldKernel();
});

const plate = { id: 'p', type: 'box', x: 40, y: 30, z: 10 };
const rectangle = (id: string, z: number, w: number, h: number): SketchFeature =>
  drawRectangle(newSketch(id, 'XY', z), { x: 0, y: 0 }, { x: w, y: h }, false);

/** A box with a pocket 10 x 8, 4 deep from the top, as the app makes it. */
function pocketed(): PcadDocument {
  const base = doc(plate);
  const sketched = {
    ...base,
    version: 2,
    requires: ['sketch'],
    features: [...base.features, rectangle('s', 10, 10, 8)],
  };
  return addPad(sketched as PcadDocument, 's', { h: 1, h2: 4 }, 'subtract').doc;
}

/** What a bevel d x d takes off or adds around a w x h rectangle that gets smaller by it. */
const inwards = (w: number, h: number, d: number) => d * d * (w + h) - (4 * d ** 3) / 3;
const outwards = (w: number, h: number, d: number) => d * d * (w + h) + (4 * d ** 3) / 3;

function volumeOf(d: PcadDocument): number {
  const { result, diagnostics } = new Evaluator(kernel).evaluate(d);
  expect(diagnostics).toEqual([]);
  expect(closedProblem(result!.solid)).toBeUndefined();
  return result!.volume;
}

describe('adding a round or bevel', () => {
  test('on a box: it becomes the result, and what used the box uses it', () => {
    const d = doc(plate, { id: 'm', type: 'transform', input: 'p', translate: [1, 2, 3], rotate: [0, 0, 0] });
    const base = rimBase(d, d.features[0])!;
    const added = addRim(d, base.id, { type: 'bevel', at: 'top', d: 2 });
    expect(added.doc.features.map((f) => f.id)).toEqual(['p', 'bevel1', 'm']);
    expect(added.doc).toMatchObject({ version: 2, requires: ['rims'], root: 'm' });
    expect(findFeature(added.doc, 'm')).toMatchObject({ input: 'bevel1' });
    expect(volumeOf(added.doc)).toBeCloseTo(12000 - inwards(40, 30, 2), 8);
    // Without it, the file is the version 1 file it was.
    expect(withoutFeature(added.doc, 'bevel1')).toEqual(d);
  });

  test('on a pocket: it goes on the pad, before the boolean, and all stay one step', () => {
    const d = pocketed();
    const pocket = findFeature(d, d.root)!;
    const base = rimBase(d, pocket)!;
    expect(base.type).toBe('pad');
    const mouth = addRim(d, base.id, { type: 'bevel', at: 'mouth', d: 1 });
    expect(volumeOf(mouth.doc)).toBeCloseTo(12000 - 320 - outwards(10, 8, 1), 8);
    const floor = addRim(mouth.doc, rimBase(mouth.doc, findFeature(mouth.doc, d.root)!)!.id, {
      type: 'bevel',
      at: 'bottom',
      d: 1,
    });
    expect(floor.doc.features.map((f) => f.type)).toEqual([
      'box',
      'sketch',
      'pad',
      'bevel',
      'bevel',
      'subtract',
    ]);
    expect(partsOf(floor.doc, findFeature(floor.doc, d.root))?.rims).toHaveLength(2);
    expect(floor.doc).toMatchObject({ requires: ['sketch', 'rims'], root: d.root });
    expect(volumeOf(floor.doc)).toBeCloseTo(12000 - 320 - outwards(10, 8, 1) + inwards(10, 8, 1), 8);
    // The pocket goes away with everything that belongs to it.
    expect(withoutFeature(floor.doc, d.root)?.features.map((f) => f.id)).toEqual(['p', 's']);
    expect(withoutFeature(floor.doc, mouth.id)?.features).toHaveLength(5);
  });

  test('a sphere, a boolean and a moved solid have no outline of their own', () => {
    const d = doc(
      plate,
      { id: 'b', type: 'sphere', r: 5, segments: 8 },
      { id: 'u', type: 'union', inputs: ['p', 'b'] },
    );
    expect(d.features.map((f) => rimBase(d, f)?.id)).toEqual(['p', undefined, undefined]);
  });
});

test('every way of saving lists what the file needs', () => {
  const rim = { id: 'r', type: 'round', input: 'p', at: 'top', r: 1, segments: 4 };
  const box = parseDocument(JSON.stringify(raw([plate, rim], { version: 2, requires: ['rims'] })));
  expect(serialiseDocument(box)).toContain('"rims"');
  const text = serialiseDocument(
    addRim(pocketed(), 'pad1', { type: 'round', at: 'mouth', r: 1, segments: 4 }).doc,
  );
  expect(JSON.parse(text).requires).toEqual(['sketch', 'rims']);
  expect(parseDocument(text)).toEqual(JSON.parse(text));
});

test('a rim that does not fit or lost its edge opens, is blamed, and can be put right', () => {
  const rim = { id: 'r', type: 'round', input: 'p', at: 'top', r: 50, segments: 4 };
  const open = (fields: object) =>
    parseDocument(JSON.stringify(raw([plate, { ...rim, ...fields }], { version: 2, requires: ['rims'] })));
  const run = (d: PcadDocument) => new Evaluator(kernel).evaluate(d);
  const big = open({});
  expect(run(big).diagnostics).toMatchObject([{ code: 'E_RIM', featureId: 'r', rim: { why: 'wall' } }]);
  expect(run(withFields(big, 'r', { r: 2 })).result).toBeDefined();
  const lost = open({ r: 1, sides: ['x+', 'gone'] });
  expect(run(lost).diagnostics).toMatchObject([
    { code: 'E_BROKEN_REF', featureId: 'r', rim: { why: 'lost', sides: ['gone'] } },
  ]);
  const fixed = withFields(lost, 'r', { sides: undefined });
  expect(fixed.features[1]).not.toHaveProperty('sides');
  expect(run(fixed).diagnostics).toEqual([]);
});

test('every face of the result leads back to its step and edge', () => {
  const d = addRim(pocketed(), 'pad1', { type: 'bevel', at: 'mouth', d: 1 }).doc;
  const { result } = new Evaluator(kernel).evaluate(d);
  const names = new Set(result!.faces.map((f) => `${f.feature} ${f.name}`));
  const { edges } = edgeLoops(findFeature(d, 'pad1') as never, findFeature(d, 's') as never)[0];
  expect(names).toEqual(
    new Set([
      ...['x-', 'x+', 'y-', 'y+', 'z-', 'z+'].map((n) => `p ${n}`),
      ...edges.flatMap((e) => [`pad1 side:${e}`, `bevel1 rim:${e}`]),
      'pad1 bottom',
    ]),
  );
});

describe('corners of a sketch', () => {
  const s = rectangle('s', 0, 40, 30);
  const points = s.entities.filter((e) => e.type === 'point').map((e) => e.id);
  const lines = s.entities.filter((e) => e.type === 'line').map((e) => e.id);

  test('are chosen by two lines or by their point', () => {
    expect(cornerAt(s, [lines[0], lines[1]])).toEqual([lines[0], lines[1]]);
    const [one, two] = s.entities.filter((e) => e.type === 'line');
    const corner = [one.a, one.b].find((id) => id === two.a || id === two.b)!;
    expect(cornerAt(s, [corner])?.toSorted()).toEqual([lines[0], lines[1]]);
    expect(cornerAt(s, [points[0], points[1]])).toBeUndefined();
    expect(cornerAt(s, [lines[0]])).toBeUndefined();
  });

  test('say why they cannot be cut', () => {
    const cut = (a: number, b: number, d: number) =>
      cutCorner(s, { type: 'chamfer', lines: [lines[a], lines[b]], d });
    expect(cut(0, 2, 1)).toEqual({ refused: 'corner' });
    expect(cut(0, 1, 30)).toEqual({ refused: 'size' });
    expect(cut(0, 1, 5)).toHaveProperty('sketch');
  });
});
