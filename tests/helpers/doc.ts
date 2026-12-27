import { parseDocument } from '../../src/core/doc/parse.ts';
import type { PcadDocument } from '../../src/core/doc/types.ts';
import { PcadError } from '../../src/core/errors.ts';

/** Raw document; the root defaults to the last feature. */
export function raw(features: unknown[], extra: Record<string, unknown> = {}): Record<string, unknown> {
  const last = features.at(-1) as { id?: unknown } | undefined;
  return { format: 'pocketcad', version: 1, name: 't', features, root: last?.id, ...extra };
}

export function doc(...features: unknown[]): PcadDocument {
  return parseDocument(JSON.stringify(raw(features)));
}

export function problems(text: string): PcadError {
  try {
    parseDocument(text);
  } catch (e) {
    if (e instanceof PcadError) return e;
    throw e;
  }
  throw new Error('expected the document to be refused');
}
