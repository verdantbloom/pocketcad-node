import type { Diagnostic } from '../errors.ts';
import { polygonProblem } from '../geom/polygon.ts';
import { checkSketch } from '../sketch/validate.ts';
import {
  finite,
  ID,
  ID_RULE,
  isObject,
  numberProblem,
  type Obj,
  type Report,
  segments,
  show,
} from './check.ts';
import type { RimPlace, Vec2 } from './types.ts';
import { capabilityOf } from './version.ts';

/** Capabilities of version 2 this app has. */
const CAPABILITIES = new Set(['sketch', 'rims']);

function size(f: Obj, field: string, report: Report): void {
  const v = f[field];
  const problem = numberProblem(v);
  if (problem) report(`"${field}" ${problem}`, field);
  else if ((v as number) <= 0) report(`"${field}" must be greater than 0, not ${v}`, field);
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

type RefCheck = (id: unknown, field: string, report: Report, kind?: 'solid' | 'sketch') => void;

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

function pad(f: Obj, report: Report, ref: RefCheck): void {
  ref(f.sketch, 'sketch', report, 'sketch');
  const h = finite(f, 'h', report);
  const h2 = f.h2 === undefined ? 0 : finite(f, 'h2', report);
  for (const [name, v] of [
    ['h', h],
    ['h2', h2],
  ] as const)
    if (v !== undefined && v < 0) report(`"${name}" must not be negative, it is ${v}`, name);
  if (h === 0 && h2 === 0) report('"h" and "h2" must not both be 0', 'h');
}

/** What a round or bevel stands on: the type of the prism, and the places earlier ones have taken. */
interface Base {
  prism: string;
  places: RimPlace[];
}
const PRISMS = new Set<unknown>(['box', 'cylinder', 'extrude', 'pad']);
/** The places that do not go together with each one. */
const AGAINST: Record<RimPlace, RimPlace[]> = {
  top: ['mouth'],
  bottom: ['foot'],
  mouth: ['top', 'foot'],
  foot: ['bottom', 'mouth'],
};
const isPlace = (v: unknown): v is RimPlace => typeof v === 'string' && Object.hasOwn(AGAINST, v);

function names(f: Obj, field: 'loops' | 'sides', report: Report): void {
  const v = f[field];
  if (v === undefined) return;
  if (!Array.isArray(v) || v.length === 0 || !v.every((name) => typeof name === 'string'))
    report(`"${field}" must be a list of one or more names`, field);
  else if (new Set(v).size !== v.length) report(`"${field}" holds the same name twice`, field);
}

/** Whether a round or bevel fits, and whether its names exist, is judged when it is built: see geom/rims.ts. */
function rim(f: Obj, report: Report, ref: RefCheck, bases: Map<unknown, Base>): void {
  let found = true;
  ref(f.input, 'input', (message, field) => {
    found = false;
    report(message, field);
  });
  if (f.type === 'round') {
    size(f, 'r', report);
    segments(f, 1, report);
  } else {
    size(f, 'd', report);
    if (f.d2 !== undefined) size(f, 'd2', report);
  }
  names(f, 'loops', report);
  names(f, 'sides', report);
  if (f.loops !== undefined && f.sides !== undefined)
    report('"loops" and "sides" do not go together', 'sides');
  const { at } = f;
  if (!isPlace(at)) report(`"at" must be "top", "bottom", "mouth" or "foot", not ${show(at)}`, 'at');

  const base = bases.get(f.input);
  if (!base) {
    if (found)
      report(`"${f.input}" is not a box, cylinder, extrude or pad, nor a round or bevel on one`, 'input');
    return;
  }
  if (f.loops !== undefined && base.prism !== 'pad') report('"loops" can only be chosen on a pad', 'loops');
  if (!isPlace(at)) return;
  if (base.prism !== 'pad' && at !== 'top' && at !== 'bottom') report(`only a pad has a "${at}"`, 'at');
  const clash = base.places.find((other) => AGAINST[at].includes(other));
  if (clash) report(`"${at}" does not go together with the "${clash}" of an earlier round or bevel`, 'at');
}

type Check = (f: Obj, report: Report, ref: RefCheck, bases: Map<unknown, Base>) => void;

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
      segments(f, 3, r);
    },
  ],
  [
    'sphere',
    (f, r) => {
      size(f, 'r', r);
      segments(f, 3, r);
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

const VERSION_2 = new Map<unknown, Check>([
  ['sketch', checkSketch],
  ['pad', pad],
  ['round', rim],
  ['bevel', rim],
]);

/** Checks a parsed JSON value against the rules of its version. Returns every problem found; empty means valid. */
export function validateDocument(value: unknown): Diagnostic[] {
  const out: Diagnostic[] = [];
  const invalid = (message: string, featureId?: string, field?: string, part?: string) => {
    const d: Diagnostic = { severity: 'error', code: 'E_INVALID', message };
    if (featureId !== undefined) d.featureId = featureId;
    if (field !== undefined) d.field = field;
    if (part !== undefined) d.part = part;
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
  if (value.version !== 1 && value.version !== 2) {
    invalid(`Unsupported "version" ${show(value.version)}: this app reads versions 1 and 2.`);
    return out;
  }
  // A file that needs more than this app has is refused before anything in it is judged.
  const requires = value.version === 2 ? (value.requires ?? []) : [];
  if (!Array.isArray(requires) || !requires.every((r) => typeof r === 'string')) {
    invalid('"requires" must be a list of names.');
    return out;
  }
  for (const name of new Set(requires))
    if (!CAPABILITIES.has(name))
      out.push({
        severity: 'error',
        code: 'E_UNSUPPORTED',
        message: `This file needs ${show(name)}, which this app does not have yet.`,
      });
  if (out.length > 0) return out;
  if (value.name !== undefined && typeof value.name !== 'string') invalid('"name" must be text.');
  if (!Array.isArray(value.features)) {
    invalid('"features" must be a list.');
    return out;
  }

  const allIds = new Set<unknown>(value.features.map((f) => (isObject(f) ? f.id : undefined)));
  const earlier = new Map<unknown, 'solid' | 'sketch'>();
  const bases = new Map<unknown, Base>();
  value.features.forEach((f: unknown, index) => {
    if (!isObject(f)) {
      invalid(`Feature number ${index + 1} must be an object.`);
      return;
    }
    const id = typeof f.id === 'string' ? f.id : undefined;
    const label = id === undefined ? `Feature number ${index + 1}` : `Feature "${id}"`;
    const report: Report = (message, field, part) => invalid(`${label}: ${message}.`, id, field, part);

    if (id === undefined || !ID.test(id)) report(`${ID_RULE}, not ${show(f.id)}`, 'id');
    else if (earlier.has(id)) report('this id is used by more than one feature', 'id');

    const ref: RefCheck = (input, field, rep, wanted = 'solid') => {
      if (typeof input !== 'string') rep(`"${field}" must name a feature, not ${show(input)}`, field);
      else if (earlier.has(input)) {
        if (earlier.get(input) !== wanted)
          rep(`"${input}" is ${wanted === 'sketch' ? 'not a sketch' : 'a sketch, not a solid'}`, field);
      } else if (input === id) rep(`input "${input}" is the feature itself`, field);
      else if (allIds.has(input))
        rep(`input "${input}" comes later in the list; inputs must come earlier`, field);
      else rep(`input "${input}" does not exist`, field);
    };
    const newer = value.version === 2 ? VERSION_2.get(f.type) : undefined;
    const check = CHECKS.get(f.type) ?? newer;
    const capability = capabilityOf(f.type);
    if (newer && capability && !requires.includes(capability))
      report(`the file uses a ${f.type} but does not list "${capability}" in "requires"`, 'type');
    if (check) check(f, report, ref, bases);
    else report(`unknown feature type ${show(f.type)}`, 'type');
    if (id === undefined || earlier.has(id)) return;
    earlier.set(id, f.type === 'sketch' ? 'sketch' : 'solid');
    const base = capability === 'rims' ? bases.get(f.input) : undefined;
    if (PRISMS.has(f.type)) bases.set(id, { prism: f.type as string, places: [] });
    else if (base) bases.set(id, { ...base, places: isPlace(f.at) ? [...base.places, f.at] : base.places });
  });

  if (value.root === undefined) invalid('"root" is missing: it must name the feature to show.');
  else if (typeof value.root !== 'string' || !earlier.has(value.root))
    invalid(`"root" names ${show(value.root)}, which is not a feature in this document.`);
  else if (earlier.get(value.root) === 'sketch')
    invalid(`"root" names ${show(value.root)}, which is a sketch, not a solid.`);
  return out;
}
