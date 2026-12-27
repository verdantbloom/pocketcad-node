import { signal } from '@preact/signals';
import {
  addFeature as add,
  deleteLastFeature as deleteLast,
  findFeature,
  newDocument,
  withFields,
} from '../core/doc/edit.ts';
import type { FeatureType, PcadDocument } from '../core/doc/types.ts';
import { validateDocument } from '../core/doc/validate.ts';
import type { Diagnostic } from '../core/errors.ts';

/** The open document. It is always valid: an edit that would break a rule is refused. */
export const doc = signal<PcadDocument>(newDocument());
export const selectedId = signal<string>(doc.value.root);
/** True when there are changes that have not been saved. */
export const changed = signal(false);
/** Goes up each time a whole new document is shown, which is when the view should fit it. */
export const opened = signal(0);
/** Message about something that went wrong outside the model, such as a file that cannot be read. */
export const notice = signal<{ file?: string; title: string; lines: string[] } | undefined>(undefined);

export function openDocument(next: PcadDocument): void {
  doc.value = next;
  selectedId.value = next.root;
  changed.value = false;
  notice.value = undefined;
  opened.value++;
}

function change(next: PcadDocument): void {
  if (next === doc.value) return;
  doc.value = next;
  changed.value = true;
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

export function addFeature(type: FeatureType): void {
  const added = add(doc.value, type);
  change(added.doc);
  selectedId.value = added.id;
}

export function deleteLastFeature(): void {
  const next = deleteLast(doc.value);
  change(next);
  if (!findFeature(next, selectedId.value)) selectedId.value = next.root;
}

export function setRoot(id: string): void {
  change({ ...doc.value, root: id });
}
