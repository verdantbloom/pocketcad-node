import { newSketch } from '../sketch/edit.ts';
import { chainEnd, chainOf, partsOf, redirected } from './rims.ts';
import type {
  BooleanFeature,
  Feature,
  FeatureType,
  PadFeature,
  PcadDocument,
  PlaneName,
  RimFeature,
} from './types.ts';
import { inputsOf, isRim, isSolid } from './types.ts';
import { atLowestVersion } from './version.ts';

/** Types that can be added with nothing but starting values. */
export type SimpleType = Exclude<FeatureType, 'sketch' | 'pad' | 'round' | 'bevel'>;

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

/**
 * Copy of the document with some fields of one feature replaced. A field set to undefined goes away. The result is
 * not validated.
 */
export function withFields(doc: PcadDocument, id: string, fields: Record<string, unknown>): PcadDocument {
  const change = (f: Feature) => {
    const all = Object.entries({ ...f, ...fields });
    return Object.fromEntries(
      all.filter(([key, v]) => v !== undefined || !(key in fields)),
    ) as unknown as Feature;
  };
  return { ...doc, features: doc.features.map((f) => (f.id === id ? change(f) : f)) };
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
 * The feature a new round or bevel of a step goes on, or undefined when the step has no outline of its own. For a
 * pocket or a joined pad that is the pad, with what is on it already, and not the boolean: edges are treated first.
 */
export function rimBase(doc: PcadDocument, f: Feature): Feature | undefined {
  const parts = partsOf(doc, f);
  if (parts) return parts.rims.at(-1) ?? parts.pad;
  return chainOf(doc, f) && chainEnd(doc, f);
}

/** `id` and `input` are filled in. */
export type NewRim = RimFeature extends infer R
  ? R extends RimFeature
    ? Omit<R, 'id' | 'input'>
    : never
  : never;

/** Puts a round or bevel right after `base`. Everything that used `base` uses the new feature instead. */
export function addRim(doc: PcadDocument, base: string, rim: NewRim): { doc: PcadDocument; id: string } {
  const id = freeId(doc, rim.type);
  const { type, ...fields } = rim;
  const feature = { id, type, input: base, ...fields } as RimFeature;
  const next = redirected(doc, base, id);
  const at = doc.features.findIndex((f) => f.id === base) + 1;
  return { doc: atLowestVersion({ ...next, features: next.features.toSpliced(at, 0, feature) }), id };
}

/** The document without one step, or undefined when something else needs it or no solid would be left. */
export function withoutFeature(doc: PcadDocument, id: string): PcadDocument | undefined {
  const f = findFeature(doc, id);
  if (!f) return undefined;
  // What was built on a round or bevel goes on without it.
  if (isRim(f)) {
    const next = redirected(doc, id, f.input);
    return atLowestVersion({ ...next, features: next.features.filter((g) => g.id !== id) });
  }
  if (doc.features.some((g) => inputsOf(g).includes(id))) return undefined;
  const parts = partsOf(doc, f);
  const own: Feature[] = parts ? [f, parts.pad, ...parts.rims] : [f];
  const features = doc.features.filter((g) => !own.includes(g));
  const last = features.findLast(isSolid);
  if (!last) return undefined;
  const root = doc.root !== id ? doc.root : parts ? inputsOf(f)[0] : last.id;
  return atLowestVersion({ ...doc, features, root });
}

/** Removes the last step. Nothing can depend on it, because inputs only name earlier features. */
export function deleteLastFeature(doc: PcadDocument): PcadDocument {
  return withoutFeature(doc, doc.features[doc.features.length - 1].id) ?? doc;
}
