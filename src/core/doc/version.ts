import type { PcadDocument } from './types.ts';

/** The capability of version 2 that a type of feature needs, or undefined for those of version 1. */
export function capabilityOf(type: unknown): 'sketch' | 'rims' | undefined {
  if (type === 'sketch' || type === 'pad') return 'sketch';
  return type === 'round' || type === 'bevel' ? 'rims' : undefined;
}

/**
 * The same document in the lowest version that can hold it, with `requires` naming exactly what is used.
 * Keys that version 2 introduced keep a version 2 document at 2, even where they change no geometry.
 */
export function atLowestVersion(doc: PcadDocument): PcadDocument {
  const { format, version, name, requires, ...rest } = doc;
  const named = name === undefined ? {} : { name };
  const used = new Set(doc.features.map((f) => capabilityOf(f.type)));
  const needed = (['sketch', 'rims'] as const).filter((c) => used.has(c));
  if (needed.length === 0) {
    if (version === 1) return doc;
    const keeps = 'ext' in rest || 'params' in rest || doc.features.some((f) => 'label' in f);
    if (!keeps) return { format, version: 1, ...named, ...rest } as PcadDocument;
  }
  if (version === 2) {
    const listed = requires ?? [];
    if (listed.length === needed.length && needed.every((c) => listed.includes(c))) return doc;
  }
  return { format, version: 2, ...named, requires: needed, ...rest } as PcadDocument;
}
