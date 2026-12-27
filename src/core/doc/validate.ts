import type { Diagnostic } from '../errors.ts';
import { polygonProblem } from '../geom/polygon.ts';
import type { Vec2 } from './types.ts';

const ID = /^[A-Za-z0-9_.-]{1,64}$/;
export const MIN_SEGMENTS = 3;
export const MAX_SEGMENTS = 1024;

type Obj = Record<string, unknown>;
type Report = (message: string, field?: string) => void;

function isObject(v: unknown): v is Obj {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Short text for a bad value, safe to put in a message. */
function show(v: unknown): string {
  if (v === undefined) return 'missing';
  if (typeof v === 'number') return String(v);
  const text = JSON.stringify(v);
  return text.length > 40 ? `${text.slice(0, 37)}...` : text;
}

function numberProblem(v: unknown): string | undefined {
  if (v === undefined) return 'is missing';
  if (typeof v !== 'number') return `must be a number, not ${show(v)}`;
  if (!Number.isFinite(v)) return 'must be a finite number';
  return undefined;
}

function size(f: Obj, field: string, report: Report): void {
  const v = f[field];
  const problem = numberProblem(v);
  if (problem) report(`"${field}" ${problem}`, field);
  else if ((v as number) <= 0) report(`"${field}" must be greater than 0, not ${v}`, field);
}

function segments(f: Obj, report: Report): void {
  const v = f.segments;
  const problem = numberProblem(v);
  if (problem) report(`"segments" ${problem}`, 'segments');
  else if (!Number.isInteger(v) || (v as number) < MIN_SEGMENTS || (v as number) > MAX_SEGMENTS)
    report(`"segments" must be a whole number from ${MIN_SEGMENTS} to ${MAX_SEGMENTS}, not ${v}`, 'segments');
}

function vec3(f: Obj, field: string, report: Report): void {
  const v = f[field];
  if (!Array.isArray(v) || v.length !== 3) {
    report(`"${field}" must be a list of 3 numbers`, field);
    return;
  }
  v.forEach((c, i) => {
    const problem = numberProblem(c);
    if (problem) report(`"${field}" ${'xyz'[i]} ${problem}`, field);
  });
}

function points(f: Obj, report: Report): void {
  const v = f.points;
  if (!Array.isArray(v)) {
    report('"points" must be a list of [x, y] pairs', 'points');
    return;
  }
  for (let i = 0; i < v.length; i++) {
    const p = v[i];
    if (!Array.isArray(p) || p.length !== 2) {
      report(`point ${i + 1} must be a pair [x, y]`, 'points');
      return;
    }
    const problem = numberProblem(p[0]) ?? numberProblem(p[1]);
    if (problem) {
      report(`point ${i + 1} ${problem}`, 'points');
      return;
    }
  }
  const problem = polygonProblem(v as Vec2[]);
  if (problem) report(problem, 'points');
}

type RefCheck = (id: unknown, field: string, report: Report) => void;

function inputs(f: Obj, report: Report, ref: RefCheck): void {
  const v = f.inputs;
  if (!Array.isArray(v)) {
    report('"inputs" must be a list of feature ids', 'inputs');
    return;
  }
  if (v.length === 0) report('"inputs" is empty; at least one feature is needed', 'inputs');
  const seen = new Set<unknown>();
  for (const id of v) {
    if (seen.has(id)) report(`input ${show(id)} is listed more than once`, 'inputs');
    else ref(id, 'inputs', report);
    seen.add(id);
  }
}

type Check = (f: Obj, report: Report, ref: RefCheck) => void;

const CHECKS = new Map<unknown, Check>([
  [
    'box',
    (f, r) => {
      size(f, 'x', r);
      size(f, 'y', r);
      size(f, 'z', r);
    },
  ],
  [
    'cylinder',
    (f, r) => {
      size(f, 'r', r);
      size(f, 'h', r);
      segments(f, r);
    },
  ],
  [
    'sphere',
    (f, r) => {
      size(f, 'r', r);
      segments(f, r);
    },
  ],
  [
    'extrude',
    (f, r) => {
      points(f, r);
      size(f, 'h', r);
    },
  ],
  [
    'transform',
    (f, r, ref) => {
      ref(f.input, 'input', r);
      vec3(f, 'translate', r);
      vec3(f, 'rotate', r);
    },
  ],
  ['union', inputs],
  ['subtract', inputs],
  ['intersect', inputs],
]);

/** Checks a parsed JSON value against the version 1 rules. Returns every problem found; empty means valid. */
export function validateDocument(value: unknown): Diagnostic[] {
  const out: Diagnostic[] = [];
  const invalid = (message: string, featureId?: string, field?: string) => {
    const d: Diagnostic = { severity: 'error', code: 'E_INVALID', message };
    if (featureId !== undefined) d.featureId = featureId;
    if (field !== undefined) d.field = field;
    out.push(d);
  };

  if (!isObject(value)) {
    invalid('This is not a pocketcad document: the file must hold a JSON object.');
    return out;
  }
  if (value.format !== 'pocketcad') {
    invalid(`This is not a pocketcad document: "format" is ${show(value.format)}, expected "pocketcad".`);
    return out;
  }
  if (value.version !== 1) {
    invalid(`Unsupported "version" ${show(value.version)}: this app reads version 1 documents.`);
    return out;
  }
  if (value.name !== undefined && typeof value.name !== 'string') invalid('"name" must be text.');
  if (!Array.isArray(value.features)) {
    invalid('"features" must be a list.');
    return out;
  }

  const allIds = new Set<unknown>(value.features.map((f) => (isObject(f) ? f.id : undefined)));
  const earlier = new Set<unknown>();
  value.features.forEach((f: unknown, index) => {
    if (!isObject(f)) {
      invalid(`Feature number ${index + 1} must be an object.`);
      return;
    }
    const id = typeof f.id === 'string' ? f.id : undefined;
    const label = id === undefined ? `Feature number ${index + 1}` : `Feature "${id}"`;
    const report: Report = (message, field) => invalid(`${label}: ${message}.`, id, field);

    if (id === undefined || !ID.test(id))
      report(`"id" must be 1 to 64 letters, digits, "_", "." or "-", not ${show(f.id)}`, 'id');
    else if (earlier.has(id)) report('this id is used by more than one feature', 'id');

    const ref: RefCheck = (input, field, rep) => {
      if (typeof input !== 'string') rep(`"${field}" must name a feature, not ${show(input)}`, field);
      else if (earlier.has(input)) return;
      else if (input === id) rep(`input "${input}" is the feature itself`, field);
      else if (allIds.has(input))
        rep(`input "${input}" comes later in the list; inputs must come earlier`, field);
      else rep(`input "${input}" does not exist`, field);
    };
    const check = CHECKS.get(f.type);
    if (check) check(f, report, ref);
    else report(`unknown feature type ${show(f.type)}`, 'type');
    if (id !== undefined) earlier.add(id);
  });

  if (value.root === undefined) invalid('"root" is missing: it must name the feature to show.');
  else if (typeof value.root !== 'string' || !earlier.has(value.root))
    invalid(`"root" names ${show(value.root)}, which is not a feature in this document.`);
  return out;
}
