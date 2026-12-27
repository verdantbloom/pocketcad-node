import { computed, signal } from '@preact/signals';
import { findFeature, type NewRim, rimBase, addRim as withRim } from '../core/doc/edit.ts';
import { chainEnd, chainOf, partsOf, usersOf } from '../core/doc/rims.ts';
import {
  type Feature,
  isRim,
  type PcadDocument,
  type PrismFeature,
  type RimFeature,
  type RimPlace,
  type SketchFeature,
} from '../core/doc/types.ts';
import { edgeLoops, RimError, rimmed } from '../core/geom/rims.ts';
import { ProfileError } from '../core/sketch/profile.ts';
import { doc, editFeature, insertRim, selectedId } from './store.ts';

/** The solid whose edges a step is about: its prism, with all rounds and bevels on it. */
export interface Subject {
  prism: PrismFeature;
  sketch?: SketchFeature;
  rims: RimFeature[];
  /** What a boolean does with it, which decides what its places are called. */
  use: 'own' | 'joined' | 'cut';
}

/** Undefined when the step has no edges that can be rounded. */
export function subjectOf(d: PcadDocument, f: Feature): Subject | undefined {
  const base = rimBase(d, f);
  const chain = chainOf(d, base);
  if (!base || !chain) return undefined;
  const { prism, rims } = chain;
  const sketch = prism.type === 'pad' ? findFeature(d, prism.sketch) : undefined;
  const end = chainEnd(d, base).id;
  const user = usersOf(d, end).find((u) => 'inputs' in u && u.inputs.indexOf(end) > 0);
  const use = user?.type === 'subtract' ? 'cut' : user?.type === 'union' ? 'joined' : 'own';
  return { prism, sketch: sketch as SketchFeature | undefined, rims, use };
}

export type PlaceName = RimPlace | 'opening' | 'floor' | 'boss-foot';

/** Where a round or bevel makes sense, with the name of the place for this use. */
export function placesOf({ prism, use }: Subject): { at: RimPlace; name: PlaceName }[] {
  const plain = (...all: RimPlace[]) => all.map((at) => ({ at, name: at as PlaceName }));
  if (prism.type !== 'pad') return plain('top', 'bottom');
  if (use === 'own') return plain('top', 'bottom', 'mouth', 'foot');
  // A pocket is cut downwards or upwards from its sketch, and a boss can stand on either side too.
  const { h, h2 = 0 } = prism;
  if (use === 'cut')
    return h2 >= h
      ? [
          { at: 'mouth', name: 'opening' },
          { at: 'bottom', name: 'floor' },
        ]
      : [
          { at: 'foot', name: 'opening' },
          { at: 'top', name: 'floor' },
        ];
  return h >= h2
    ? [...plain('top'), { at: 'foot', name: 'boss-foot' }]
    : [...plain('bottom'), { at: 'mouth', name: 'boss-foot' }];
}

/** The outlines to choose from. Nothing while the sketch has no closed outline. */
export function loopsOf({ prism, sketch }: Subject): { hole: boolean; edges: string[] }[] {
  try {
    return edgeLoops(prism, sketch);
  } catch (e) {
    if (e instanceof ProfileError) return [];
    throw e;
  }
}

function fits(d: PcadDocument, id: string, sketch?: SketchFeature): boolean {
  try {
    rimmed(chainOf(d, findFeature(d, id))!, sketch);
    return true;
  } catch (e) {
    // An open outline is no fault of the size.
    return !(e instanceof RimError);
  }
}

/** Adds a round or bevel on whole outlines, at the first place that has none, in a size that fits if there is one. */
export function addRim(step: string, type: RimFeature['type']): void {
  const d = doc.value;
  const f = findFeature(d, step);
  const base = f && rimBase(d, f);
  const subject = f && subjectOf(d, f);
  if (!base || !subject) return;
  const places = placesOf(subject).map((p) => p.at);
  const taken = subject.rims.map((r) => r.at);
  const make = (at: RimPlace, size: number) => {
    const rim: NewRim = type === 'round' ? { type, at, r: size, segments: 8 } : { type, at, d: size };
    return withRim(d, base.id, rim);
  };
  const free = places.filter((at) => !taken.some((other) => other === at || clash(other, at)));
  const tries = free.flatMap((at) => [2, 1, 0.5, 0.2, 0.1].map((size) => ({ at, size })));
  const good = tries.find(({ at, size }) => {
    const made = make(at, size);
    return fits(made.doc, made.id, subject.sketch);
  });
  // With every place taken it goes on the last one again, and its fault says what to do.
  const { at, size } = good ?? { at: free[0] ?? taken[taken.length - 1], size: 2 };
  // On a pocket or a joined pad it is part of that step, which stays selected.
  const inside = partsOf(d, f) !== undefined;
  insertRim(make(at, size), inside ? step : undefined);
}

const CLASHES = ['top mouth', 'mouth top', 'bottom foot', 'foot bottom', 'mouth foot', 'foot mouth'];
/** Places that cannot both be treated on one solid. */
export const clash = (a: RimPlace, b: RimPlace): boolean => CLASHES.includes(`${a} ${b}`);

// ---- choosing edges ----

export type ChoiceProblem = 'need-one' | 'only-one' | 'elsewhere' | 'not-here';
/** Why the last choice of an edge was not taken. */
export const choiceProblem = signal<{ rim: string; why: ChoiceProblem } | undefined>(undefined);
const pickingFor = signal<string | undefined>(undefined);

const selected = computed(() => {
  const f = findFeature(doc.value, selectedId.value);
  return f && { f, subject: subjectOf(doc.value, f), parts: partsOf(doc.value, f) };
});
const ownRims = computed((): RimFeature[] => {
  const s = selected.value;
  if (s && isRim(s.f)) return [s.f];
  return s?.parts?.rims ?? [];
});
/** The round or bevel whose edges are being tapped in the view. */
export const picking = computed(() => ownRims.value.find((r) => r.id === pickingFor.value));
/** The rounds and bevels whose faces stand out in the view. */
export const marked = computed((): string[] =>
  (picking.value ? [picking.value] : ownRims.value).map((r) => r.id),
);

export function startPicking(rim: string): void {
  choiceProblem.value = undefined;
  pickingFor.value = rim;
}
export function stopPicking(): void {
  choiceProblem.value = undefined;
  pickingFor.value = undefined;
}

export type EdgeMode = 'all' | 'loops' | 'sides';
export const modeOf = (rim: RimFeature): EdgeMode => (rim.sides ? 'sides' : rim.loops ? 'loops' : 'all');

const refuse = (rim: RimFeature, why: ChoiceProblem) => {
  choiceProblem.value = { rim: rim.id, why };
};

function choose(rim: RimFeature, field: 'loops' | 'sides', names: string[]): void {
  if (names.length === 0) {
    refuse(rim, 'need-one');
    return;
  }
  choiceProblem.value = undefined;
  editFeature(rim.id, { loops: undefined, sides: undefined, [field]: names });
}

/** Changes between whole outlines and single edges, starting from what is there now. */
export function setMode(rim: RimFeature, subject: Subject, mode: EdgeMode): void {
  const loops = loopsOf(subject);
  choiceProblem.value = undefined;
  if (mode === 'all') editFeature(rim.id, { loops: undefined, sides: undefined });
  if (mode === 'loops' && loops.length > 0) choose(rim, 'loops', [loops[0].edges[0]]);
  if (mode === 'sides') {
    const isChosen = (edges: string[]) => !rim.loops || edges.some((e) => rim.loops!.includes(e));
    const edges = loops.filter((l) => isChosen(l.edges)).flatMap((l) => l.edges);
    choose(rim, 'sides', edges);
  }
}

export function toggleSide(rim: RimFeature, side: string): void {
  const now = rim.sides ?? [];
  choose(rim, 'sides', now.includes(side) ? now.filter((s) => s !== side) : [...now, side]);
}

/** A loop is named by any one of its edges. */
export function toggleLoop(rim: RimFeature, edges: string[]): void {
  const now = rim.loops ?? [];
  const without = now.filter((name) => !edges.includes(name));
  choose(rim, 'loops', without.length < now.length ? without : [...now, edges[0]]);
}

const ENDS: Record<string, RimPlace | undefined> = {
  top: 'top',
  'z+': 'top',
  bottom: 'bottom',
  'z-': 'bottom',
};

/** A face of the shown solid was tapped while edges are chosen: a wall, a rim or an end. */
export function tapFace(face: { feature: string; name: string }): void {
  const [rim, subject] = [picking.value, selected.value?.subject];
  if (!rim || !subject) return;
  if (![subject.prism, ...subject.rims].some((f) => f.id === face.feature)) {
    refuse(rim, 'elsewhere');
    return;
  }
  const at = ENDS[face.name];
  if (at) {
    const possible = placesOf(subject).some((p) => p.at === at);
    if (possible && editFeature(rim.id, { at }).length === 0) choiceProblem.value = undefined;
    else refuse(rim, 'not-here');
    return;
  }
  const edge = face.name.replace(/^(side|rim):/, '');
  const loops = loopsOf(subject);
  const loop = loops.find((l) => l.edges.includes(edge));
  if (!loop) return;
  if (rim.sides) toggleSide(rim, edge);
  else if (loops.length > 1) toggleLoop(rim, loop.edges);
  else if (loop.edges.length > 1) choose(rim, 'sides', [edge]);
  else refuse(rim, 'only-one');
}
