import { describe, expect, test } from 'vitest';
import {
  addFeature,
  addPad,
  addSketch,
  deleteLastFeature,
  newDocument,
  type SimpleType,
  withFields,
  withoutFeature,
} from '../../src/core/doc/edit.ts';
import { parseDocument, serialiseDocument } from '../../src/core/doc/parse.ts';
import { partsOf } from '../../src/core/doc/rims.ts';
import { validateDocument } from '../../src/core/doc/validate.ts';
import { doc, problems, raw } from '../helpers/doc.ts';

const box = { id: 'bad', type: 'box', x: 1, y: 1, z: 1 };
const ok = { id: 'ok', type: 'box', x: 1, y: 1, z: 1 };
const cylinder = { id: 'bad', type: 'cylinder', r: 1, h: 1, segments: 8 };
const square = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];
const extrude = { id: 'bad', type: 'extrude', points: square, h: 1 };
const transform = { id: 'bad', type: 'transform', input: 'ok', translate: [0, 0, 0], rotate: [0, 0, 0] };

describe('reject rules name the feature', () => {
  test.each<[string, unknown[]]>([
    ['duplicate id', [box, box]],
    ['unknown type', [{ id: 'bad', type: 'teapot' }]],
    ['type that is an Object method', [{ id: 'bad', type: 'constructor' }]],
    ['missing type', [{ id: 'bad' }]],
    ['missing input', [ok, { ...transform, input: 'gone' }]],
    ['input absent', [ok, { ...transform, input: undefined }]],
    ['later input', [{ ...transform, id: 'bad' }, ok]],
    ['own input', [{ ...transform, input: 'bad' }]],
    ['repeated input', [ok, { id: 'bad', type: 'union', inputs: ['ok', 'ok'] }]],
    ['empty union', [ok, { id: 'bad', type: 'union', inputs: [] }]],
    ['empty subtract', [ok, { id: 'bad', type: 'subtract', inputs: [] }]],
    ['empty intersect', [ok, { id: 'bad', type: 'intersect', inputs: [] }]],
    ['inputs not a list', [ok, { id: 'bad', type: 'union', inputs: 'ok' }]],
    ['zero size', [{ ...box, x: 0 }]],
    ['negative size', [{ ...box, z: -2 }]],
    ['missing size', [{ ...box, y: undefined }]],
    ['size as text', [{ ...box, y: '4' }]],
    ['zero radius', [{ id: 'bad', type: 'sphere', r: 0, segments: 8 }]],
    ['zero height', [{ ...extrude, h: 0 }]],
    ['segments 2', [{ ...cylinder, segments: 2 }]],
    ['segments 1025', [{ ...cylinder, segments: 1025 }]],
    ['segments 8.5', [{ id: 'bad', type: 'sphere', r: 1, segments: 8.5 }]],
    ['short translate', [ok, { ...transform, translate: [0, 0] }]],
    ['text in rotate', [ok, { ...transform, rotate: [0, '9', 0] }]],
    ['two points', [{ ...extrude, points: square.slice(0, 2) }]],
    ['repeated point', [{ ...extrude, points: [[0, 0], ...square] }]],
    ['repeated closing point', [{ ...extrude, points: [...square, [0, 0]] }]],
    [
      'zero area',
      [
        {
          ...extrude,
          points: [
            [0, 0],
            [1, 1],
            [2, 2],
          ],
        },
      ],
    ],
    [
      'crossing',
      [
        {
          ...extrude,
          points: [
            [0, 0],
            [1, 1],
            [1, 0],
            [0, 2],
          ],
        },
      ],
    ],
    ['point that is not a pair', [{ ...extrude, points: [[0, 0], [1], [1, 1]] }]],
  ])('%s', (_, features) => {
    const error = problems(JSON.stringify(raw(features, { root: 'bad' })));
    expect(error.diagnostics.every((d) => d.code === 'E_INVALID')).toBe(true);
    const about = error.diagnostics.find((d) => d.featureId === 'bad');
    expect(about?.message).toContain('"bad"');
  });

  test('a number too large for a double', () => {
    const text = JSON.stringify(raw([box])).replace('"x":1', '"x":1e999');
    expect(problems(text).message).toMatch(/"bad".*finite/);
  });

  test.each(['', 'has space', 'x'.repeat(65), 'é', 7, null])('malformed id %j', (id) => {
    expect(problems(JSON.stringify(raw([{ ...box, id }]))).message).toMatch(/"id" must be/);
  });
});

describe('reject rules for the whole document', () => {
  test.each<[string, string, RegExp]>([
    ['not JSON', '{', /not valid JSON/],
    ['not an object', '[]', /JSON object/],
    ['wrong format', JSON.stringify(raw([box], { format: 'x' })), /"format" is "x"/],
    ['version 3', JSON.stringify(raw([box], { version: 3 })), /"version" 3/],
    ['version as text', JSON.stringify(raw([box], { version: '1' })), /"version"/],
    ['missing root', JSON.stringify(raw([box], { root: undefined })), /"root" is missing/],
    ['unknown root', JSON.stringify(raw([box], { root: 'q' })), /"root" names "q"/],
    ['no features', JSON.stringify(raw([], { root: 'q' })), /"root"/],
    ['features not a list', JSON.stringify(raw([], { features: {} })), /"features" must be a list/],
  ])('%s', (_, text, message) => {
    expect(problems(text).message).toMatch(message);
  });

  test('all problems are reported, not only the first', () => {
    const error = problems(JSON.stringify(raw([{ ...box, x: 0, y: -1 }], { root: 'q' })));
    expect(error.diagnostics).toHaveLength(3);
  });
});

test('segments limits 3 and 1024 are accepted', () => {
  for (const segments of [3, 1024, 8]) doc({ ...cylinder, segments });
});

test('unknown fields survive load, edit and save', () => {
  const source = raw([{ ...ok, future: { a: [1, null] } }], { other: { keep: true } });
  const loaded = parseDocument(JSON.stringify(source));
  expect(JSON.parse(serialiseDocument(loaded))).toEqual(source);
  const edited = JSON.parse(serialiseDocument(withFields(loaded, 'ok', { x: 9 })));
  expect(edited).toEqual({ ...source, features: [{ ...ok, x: 9, future: { a: [1, null] } }] });
});

describe('editing', () => {
  const types: SimpleType[] = [
    'box',
    'cylinder',
    'sphere',
    'extrude',
    'transform',
    'union',
    'subtract',
    'intersect',
  ];

  test('every type can be added with starting values that are valid', () => {
    let d = newDocument();
    for (const type of types) {
      const added = addFeature(d, type);
      d = added.doc;
      expect(d.root).toBe(added.id);
      expect(validateDocument(d)).toEqual([]);
    }
    expect(new Set(d.features.map((f) => f.id)).size).toBe(types.length + 1);
  });

  test('a new boolean takes the two newest unused features, oldest first', () => {
    const d = addFeature(addFeature(newDocument(), 'cylinder').doc, 'subtract').doc;
    expect(d.features[2]).toMatchObject({ inputs: ['box1', 'cylinder1'] });
  });

  test('deleting the last feature moves the root and never empties the document', () => {
    const one = newDocument();
    const two = addFeature(one, 'sphere').doc;
    expect(deleteLastFeature(two)).toEqual(one);
    expect(deleteLastFeature(one)).toBe(one);
  });
});

describe('versions', () => {
  const v2 = (extra: object, features: unknown[] = [ok]) =>
    parseDocument(JSON.stringify(raw(features, { version: 2, ...extra })));
  const saved = (d: Parameters<typeof serialiseDocument>[0]) => JSON.parse(serialiseDocument(d));

  test('a sketch makes the document version 2, and taking it away makes it version 1 again', () => {
    const one = newDocument();
    const { doc: two, id } = addSketch(one, 'XZ', 5);
    expect(two).toMatchObject({ version: 2, requires: ['sketch'], root: 'box1' });
    expect(Object.keys(two)).toEqual(['format', 'version', 'name', 'requires', 'features', 'root']);
    expect(validateDocument(two)).toEqual([]);
    expect(withoutFeature(two, id)).toEqual(one);
  });

  test('a version 2 file that needs nothing new is written as version 1', () => {
    expect(saved(v2({ requires: ['sketch'], other: 1 }))).toEqual(raw([ok], { other: 1 }));
    expect(saved(v2({}))).toEqual(raw([ok]));
  });

  test('keys that only version 2 has keep it at version 2', () => {
    expect(saved(v2({ requires: ['sketch'], ext: { a: 1 } }))).toMatchObject({ version: 2, requires: [] });
    expect(saved(v2({}, [{ ...ok, label: 'Base' }]))).toMatchObject({ version: 2 });
  });

  test('a missing capability is the only thing said, before any mistake in the file', () => {
    const text = JSON.stringify(raw([{ ...box, x: -1 }], { version: 2, requires: ['sketch', 'exact'] }));
    expect(problems(text).diagnostics).toMatchObject([{ code: 'E_UNSUPPORTED' }]);
    expect(problems(text).message).toContain('"exact"');
  });

  test('"requires" means nothing in version 1', () => {
    parseDocument(JSON.stringify(raw([ok], { requires: ['exact'] })));
  });
});

describe('pad and pocket', () => {
  const sketched = addSketch(newDocument(), 'XY', 20);

  test('a pad is the new result; a pocket is a pad and a subtract, and goes as one step', () => {
    const pad = addPad(sketched.doc, sketched.id, { h: 10, h2: 0 }, 'new');
    expect(pad.doc.root).toBe('pad1');
    const pocket = addPad(sketched.doc, sketched.id, { h: 1, h2: 5 }, 'subtract');
    expect(pocket.doc.features.slice(-2)).toEqual([
      { id: 'pad1', type: 'pad', sketch: 'sketch1', h: 1, h2: 5 },
      { id: 'subtract1', type: 'subtract', inputs: ['box1', 'pad1'] },
    ]);
    expect(validateDocument(pocket.doc)).toEqual([]);
    expect(partsOf(pocket.doc, pocket.doc.features[3])).toMatchObject({ pad: { id: 'pad1' }, rims: [] });
    expect(deleteLastFeature(pocket.doc)).toEqual(sketched.doc);
  });

  test('a pad that something else uses is a step of its own', () => {
    const { doc: d } = addPad(sketched.doc, sketched.id, { h: 1, h2: 5 }, 'subtract');
    const more = { ...d, features: [...d.features, { id: 'u', type: 'union' as const, inputs: ['pad1'] }] };
    expect(partsOf(more, more.features[3])).toBeUndefined();
  });

  test('a step that is used, or the last solid, cannot be deleted', () => {
    const { doc: d } = addPad(sketched.doc, sketched.id, { h: 1, h2: 0 }, 'new');
    expect(withoutFeature(d, 'sketch1')).toBeUndefined();
    const only = withoutFeature(d, 'box1')!;
    expect(only.features.map((f) => f.id)).toEqual(['sketch1', 'pad1']);
    expect(withoutFeature(only, 'pad1')).toBeUndefined();
    expect(deleteLastFeature(only)).toBe(only);
  });
});
