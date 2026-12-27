import { PcadError } from '../errors.ts';
import type { PcadDocument } from './types.ts';
import { validateDocument } from './validate.ts';
import { atLowestVersion } from './version.ts';

/** Turns an already parsed JSON value into a document, or throws PcadError with every problem. */
export function toDocument(value: unknown): PcadDocument {
  const problems = validateDocument(value);
  if (problems.length > 0) throw new PcadError(problems);
  return value as PcadDocument;
}

export function parseDocument(text: string): PcadDocument {
  let value: unknown;
  try {
    value = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch (e) {
    throw new PcadError([
      {
        severity: 'error',
        code: 'E_INVALID',
        message: `The file is not valid JSON: ${(e as Error).message}`,
      },
    ]);
  }
  return toDocument(value);
}

/** In the lowest version that fits. Unknown fields are ordinary properties, so they are written back unchanged. */
export function serialiseDocument(doc: PcadDocument): string {
  return `${JSON.stringify(atLowestVersion(doc), null, 2)}\n`;
}
