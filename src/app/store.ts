import { computed, signal } from '@preact/signals';
import {
  addFeature as add,
  addPad as addPadTo,
  addSketch as addSketchTo,
  deleteLastFeature as deleteLast,
  findFeature,
  newDocument,
  type PadUse,
  type SimpleType,
  withFields,
  withoutFeature,
} from '../core/doc/edit.ts';
import type { PcadDocument, PlaneName } from '../core/doc/types.ts';
import { validateDocument } from '../core/doc/validate.ts';
import type { Diagnostic } from '../core/errors.ts';

/** The open document. It is always valid: an edit that would break a rule is refused. */
export const doc = signal<PcadDocument>(newDocument());
export const selectedId = signal<string>(doc.value.root);
/** The document as it was last opened or saved. */
const kept = signal(doc.value);
/** True when there are changes that have not been saved. */
export const changed = computed(() => doc.value !== kept.value);
/** Goes up each time something is shown that the view should turn to and fit, such as a new document. */
export const opened = signal(0);
/** Message about something that went wrong outside the model, such as a file that cannot be read. */
export const notice = signal<{ file?: string; title: string; lines: string[] } | undefined>(undefined);

/** Documents are never changed in place, so a step back is only the document before it and what was selected. */
interface Step {
  doc: PcadDocument;
  selected: string;
}
const MOST_STEPS = 500;
const past = signal<Step[]>([]);
const future = signal<Step[]>([]);
export const canUndo = computed(() => past.value.length > 0);
export const canRedo = computed(() => future.value.length > 0);

const now = (): Step => ({ doc: doc.value, selected: selectedId.value });

function show(step: Step): void {
  doc.value = step.doc;
  const wanted = [selectedId.value, step.selected, step.doc.root];
  selectedId.value = wanted.find((id) => findFeature(step.doc, id))!;
}

export function undo(): void {
  const step = past.value.at(-1);
  if (!step) return;
  future.value = [...future.value, now()];
  past.value = past.value.slice(0, -1);
  show(step);
}

export function redo(): void {
  const step = future.value.at(-1);
  if (!step) return;
  past.value = [...past.value, now()];
  future.value = future.value.slice(0, -1);
  show(step);
}

export function openDocument(next: PcadDocument): void {
  doc.value = next;
  kept.value = next;
  past.value = [];
  future.value = [];
  selectedId.value = next.root;
  notice.value = undefined;
  opened.value++;
}

export function markSaved(): void {
  kept.value = doc.value;
}

/** Shows the changed document. Every change of any kind comes through here, and is one step to undo. */
function change(next: PcadDocument, selected = selectedId.value): void {
  if (next === doc.value) return;
  past.value = [...past.value, now()].slice(-MOST_STEPS);
  future.value = [];
  doc.value = next;
  selectedId.value = findFeature(next, selected) ? selected : next.root;
}

/** Applies the change and returns nothing, or leaves the document alone and returns what is wrong. */
export function editFeature(id: string, fields: Record<string, unknown>): Diagnostic[] {
  const next = withFields(doc.value, id, fields);
  const problems = validateDocument(next);
  if (problems.length === 0) change(next);
  return problems;
}

export function renameDocument(name: string): void {
  if (name !== (doc.value.name ?? '')) change({ ...doc.value, name });
}

export function addFeature(type: SimpleType): void {
  const added = add(doc.value, type);
  change(added.doc, added.id);
}

export function addSketch(plane: PlaneName, offset: number): string {
  const added = addSketchTo(doc.value, plane, offset);
  change(added.doc, added.id);
  return added.id;
}

export function addPad(sketch: string, size: { h: number; h2: number }, use: PadUse): Diagnostic[] {
  const added = addPadTo(doc.value, sketch, size, use);
  const problems = validateDocument(added.doc);
  if (problems.length > 0) return problems;
  change(added.doc, added.id);
  opened.value++;
  return [];
}

/** Shows the document with a new round or bevel in it. `select` is the step to stay at instead of the new one. */
export function insertRim(added: { doc: PcadDocument; id: string }, select = added.id): void {
  change(added.doc, select);
}

export function deleteFeature(id: string): void {
  change(withoutFeature(doc.value, id) ?? doc.value);
}

export function deleteLastFeature(): void {
  change(deleteLast(doc.value));
}

export function setRoot(id: string): void {
  change({ ...doc.value, root: id });
}
