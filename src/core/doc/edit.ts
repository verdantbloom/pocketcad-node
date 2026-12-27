import { newSketch } from '../sketch/edit.ts';
import type { BooleanFeature, Feature, FeatureType, PadFeature, PcadDocument, PlaneName } from './types.ts';
import { inputsOf, isSolid } from './types.ts';
import { atLowestVersion } from './version.ts';

/** Types that can be added with nothing but starting values. */
export type SimpleType = Exclude<FeatureType, 'sketch' | 'pad'>;

export function newDocument(): PcadDocument {
  return {
    format: 'pocketcad',
    version: 1,
    name: 'Untitled',
    features: [{ id: 'box1', type: 'box', x: 20, y: 20, z: 20 }],
    root: 'box1',
  };
}

export function findFeature(doc: PcadDocument, id: string): Feature | undefined {
  return doc.features.find((f) => f.id === id);
}

/** Copy of the document with some fields of one feature replaced. The result is not validated. */
export function withFields(doc: PcadDocument, id: string, fields: Record<string, unknown>): PcadDocument {
  return {
    ...doc,
    features: doc.features.map((f) => (f.id === id ? ({ ...f, ...fields } as Feature) : f)),
  };
}

function freeId(doc: PcadDocument, type: FeatureType): string {
  const used = new Set(doc.features.map((f) => f.id));
  let n = 1;
  while (used.has(`${type}${n}`)) n++;
  return `${type}${n}`;
}

/** Features no other feature uses yet, in document order. */
function unused(doc: PcadDocument): string[] {
  const consumed = new Set(doc.features.flatMap(inputsOf));
  return doc.features.filter((f) => isSolid(f) && !consumed.has(f.id)).map((f) => f.id);
}

function defaults(doc: PcadDocument, type: SimpleType, id: string): Feature {
  switch (type) {
    case 'box':
      return { id, type, x: 20, y: 20, z: 20 };
    case 'cylinder':
      return { id, type, r: 5, h: 30, segments: 32 };
    case 'sphere':
      return { id, type, r: 10, segments: 32 };
    case 'extrude':
      return {
        id,
        type,
        points: [
          [0, 0],
          [30, 0],
          [30, 10],
          [10, 10],
          [10, 20],
          [0, 20],
        ],
        h: 10,
      };
    case 'transform':
      return { id, type, input: doc.root, translate: [0, 0, 0], rotate: [0, 0, 0] };
    default:
      return { id, type, inputs: unused(doc).slice(-2) };
  }
}

/** Appends a feature with starting values and makes it the root, so the new step is what is shown. */
export function addFeature(doc: PcadDocument, type: SimpleType): { doc: PcadDocument; id: string } {
  const id = freeId(doc, type);
  return { doc: { ...doc, features: [...doc.features, defaults(doc, type, id)], root: id }, id };
}

/** Appends a sketch. It gives no solid, so the root stays. */
export function addSketch(
  doc: PcadDocument,
  plane: PlaneName,
  offset: number,
): { doc: PcadDocument; id: string } {
  const id = freeId(doc, 'sketch');
  const features = [...doc.features, newSketch(id, plane, offset)];
  return { doc: atLowestVersion({ ...doc, features }), id };
}

/** What happens to the solid of a pad: it is the new result, is joined to the result, or is cut from it. */
export type PadUse = 'new' | 'union' | 'subtract';

/** Appends a pad of a sketch and, to join or cut, the boolean that uses it. Returns the id to select. */
export function addPad(
  doc: PcadDocument,
  sketch: string,
  size: { h: number; h2: number },
  use: PadUse,
): { doc: PcadDocument; id: string } {
  const pad: PadFeature = { id: freeId(doc, 'pad'), type: 'pad', sketch, ...size };
  if (use === 'new') return { doc: { ...doc, features: [...doc.features, pad], root: pad.id }, id: pad.id };
  const id = freeId(doc, use);
  const both: BooleanFeature = { id, type: use, inputs: [doc.root, pad.id] };
  return { doc: { ...doc, features: [...doc.features, pad, both], root: id }, id };
}

/**
 * The pad of a pocket, or of a pad joined to the part: a boolean whose only tool is the pad right before it,
 * which nothing else uses. The app shows the two as one step. Nothing in the file marks them.
 */
export function padOf(doc: PcadDocument, f: Feature | undefined): PadFeature | undefined {
  if ((f?.type !== 'subtract' && f?.type !== 'union') || f.inputs.length !== 2) return undefined;
  const pad = doc.features[doc.features.indexOf(f) - 1];
  if (pad?.type !== 'pad' || f.inputs[1] !== pad.id || doc.root === pad.id) return undefined;
  const users = doc.features.filter((g) => inputsOf(g).includes(pad.id));
  return users.length === 1 ? pad : undefined;
}

/** The document without one step, or undefined when something else needs it or no solid would be left. */
export function withoutFeature(doc: PcadDocument, id: string): PcadDocument | undefined {
  const f = findFeature(doc, id);
  if (!f || doc.features.some((g) => inputsOf(g).includes(id))) return undefined;
  const pad = padOf(doc, f);
  const features = doc.features.filter((g) => g !== f && g !== pad);
  const last = features.findLast(isSolid);
  if (!last) return undefined;
  const root = doc.root !== id ? doc.root : pad ? inputsOf(f)[0] : last.id;
  return atLowestVersion({ ...doc, features, root });
}

/** Removes the last step. Nothing can depend on it, because inputs only name earlier features. */
export function deleteLastFeature(doc: PcadDocument): PcadDocument {
  return withoutFeature(doc, doc.features[doc.features.length - 1].id) ?? doc;
}
