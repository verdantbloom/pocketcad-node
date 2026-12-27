import type { PcadDocument } from './types.ts';

const isNewer = (type: string) => type === 'sketch' || type === 'pad';

/**
 * The same document in the lowest version that can hold it, with `requires` naming exactly what is used.
 * Keys that version 2 introduced keep a version 2 document at 2, even where they change no geometry.
 */
export function atLowestVersion(doc: PcadDocument): PcadDocument {
  const { format, version, name, requires, ...rest } = doc;
  const named = name === undefined ? {} : { name };
  if (doc.features.some((f) => isNewer(f.type))) {
    if (version === 2 && requires?.includes('sketch')) return doc;
    return { format, version: 2, ...named, requires: ['sketch'], ...rest } as PcadDocument;
  }
  if (version === 1) return doc;
  const keeps = 'ext' in rest || 'params' in rest || doc.features.some((f) => 'label' in f);
  if (!keeps) return { format, version: 1, ...named, ...rest } as PcadDocument;
  if (!requires?.includes('sketch')) return doc;
  return { ...doc, requires: requires.filter((r) => r !== 'sketch') };
}
