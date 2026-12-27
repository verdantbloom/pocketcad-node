/** Small checks shared by the validators. */
export type Obj = Record<string, unknown>;
/** `part` is the id of an entity or a constraint inside a sketch. */
export type Report = (message: string, field?: string, part?: string) => void;

export const ID = /^[A-Za-z0-9_.-]{1,64}$/;
export const ID_RULE = '"id" must be 1 to 64 letters, digits, "_", "." or "-"';
const MAX_SEGMENTS = 1024;

export function isObject(v: unknown): v is Obj {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Short text for a bad value, safe to put in a message. */
export function show(v: unknown): string {
  if (v === undefined) return 'missing';
  if (typeof v === 'number') return String(v);
  const text = JSON.stringify(v);
  return text.length > 40 ? `${text.slice(0, 37)}...` : text;
}

export function numberProblem(v: unknown): string | undefined {
  if (v === undefined) return 'is missing';
  if (typeof v !== 'number') return `must be a number, not ${show(v)}`;
  if (!Number.isFinite(v)) return 'must be a finite number';
  return undefined;
}

/** The number in `field`, or undefined after reporting what is wrong with it. */
export function finite(f: Obj, field: string, report: Report): number | undefined {
  const problem = numberProblem(f[field]);
  if (!problem) return f[field] as number;
  report(`"${field}" ${problem}`, field);
  return undefined;
}

export function segments(f: Obj, least: number, report: Report): void {
  const v = finite(f, 'segments', report);
  if (v !== undefined && (!Number.isInteger(v) || v < least || v > MAX_SEGMENTS))
    report(`"segments" must be a whole number from ${least} to ${MAX_SEGMENTS}, not ${v}`, 'segments');
}
