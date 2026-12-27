import type { Feature, FeatureType, PcadDocument } from './types.ts';
import { inputsOf } from './types.ts';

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
  return doc.features.filter((f) => !consumed.has(f.id)).map((f) => f.id);
}

function defaults(doc: PcadDocument, type: FeatureType, id: string): Feature {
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
export function addFeature(doc: PcadDocument, type: FeatureType): { doc: PcadDocument; id: string } {
  const id = freeId(doc, type);
  return { doc: { ...doc, features: [...doc.features, defaults(doc, type, id)], root: id }, id };
}

/**
 * Removes the last feature. Nothing can depend on it, because inputs only name earlier features. The only
 * feature left cannot be removed: a document without a root is not valid.
 */
export function deleteLastFeature(doc: PcadDocument): PcadDocument {
  if (doc.features.length < 2) return doc;
  const features = doc.features.slice(0, -1);
  const rootStays = features.some((f) => f.id === doc.root);
  return { ...doc, features, root: rootStays ? doc.root : features[features.length - 1].id };
}
