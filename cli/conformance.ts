/**
 * Runs every shared fixture and prints one line each. Exits 1 when any fails or none are found.
 * Usage: node cli/conformance.ts [folder ...]
 * By default it runs $POCKETCAD_FIXTURES, else ../fixtures/cad, and the version 2 folders beside it.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseDocument } from '../src/core/doc/parse.ts';
import type { SketchConstraint, SketchEntity, SketchFeature } from '../src/core/doc/types.ts';
import { PcadError } from '../src/core/errors.ts';
import { type Box3, closedProblem, surfaceArea } from '../src/core/geom/mesh.ts';
import { type CornerOperation, cutCorner } from '../src/core/sketch/corner.ts';
import { analyse, SOLVED, solve } from '../src/core/sketch/solver.ts';
import { endIds } from '../src/core/sketch/validate.ts';
import { Evaluator } from '../src/worker/eval/evaluator.ts';
import { createManifoldKernel } from '../src/worker/kernel/manifold.ts';

type Expected = { volume: number; area?: number; bbox: Box3 } | { error: string };

/** The version 1 folder. */
export function fixturesFolder(): string {
  const fromEnv = process.env.POCKETCAD_FIXTURES;
  return fromEnv ? resolve(fromEnv) : fileURLToPath(new URL('../../fixtures/cad', import.meta.url));
}

export function allFolders(): string[] {
  const parent = dirname(fixturesFolder());
  const newer = ['cad-v2', 'cad-v2-solve', 'cad-v2-rims', 'cad-v2-corners'];
  return [fixturesFolder(), ...newer.map((name) => join(parent, name))];
}

/** Names relative to the folder, without extension. Throws when there is nothing to run. */
export function listFixtures(folder: string): string[] {
  if (!existsSync(folder))
    throw new Error(
      `Fixtures folder not found: ${folder}. Set POCKETCAD_FIXTURES to the shared fixtures/cad.`,
    );
  const files = readdirSync(folder, { recursive: true, encoding: 'utf8' }).map((f) =>
    f.replaceAll('\\', '/'),
  );
  const names = files.filter((f) => f.endsWith('.pcad')).map((f) => f.slice(0, -'.pcad'.length));
  const expected = files.filter((f) => f.endsWith('.expected.json'));
  if (names.length === 0 && expected.length === 0) {
    const cases = files.filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -'.json'.length));
    if (cases.length === 0) throw new Error(`No fixtures in ${folder}.`);
    return cases.sort();
  }
  if (expected.length !== names.length || !names.every((n) => expected.includes(`${n}.expected.json`)))
    throw new Error(`Documents and expected results do not pair up in ${folder}.`);
  return names.sort();
}

export interface Outcome {
  /** Undefined when the fixture passed. */
  problem?: string;
  detail: string;
}

export function runFixture(folder: string, name: string, evaluator: Evaluator): Outcome {
  if (!existsSync(join(folder, `${name}.pcad`))) {
    const found: SolverCase | CornerCase = JSON.parse(readFileSync(join(folder, `${name}.json`), 'utf8'));
    return 'operation' in found ? runCornerCase(found) : runSolverCase(found);
  }
  const expected: Expected = JSON.parse(readFileSync(join(folder, `${name}.expected.json`), 'utf8'));
  const text = readFileSync(join(folder, `${name}.pcad`), 'utf8');

  let evaluation: ReturnType<Evaluator['evaluate']>;
  try {
    evaluation = evaluator.evaluate(parseDocument(text));
  } catch (e) {
    if (!(e instanceof PcadError)) throw e;
    evaluation = { diagnostics: e.diagnostics, blocked: [] };
  }
  const { result, diagnostics } = evaluation;
  const said = diagnostics.map((d) => `${d.code}: ${d.message}`).join(' | ');

  if ('error' in expected) {
    const ok = !result && diagnostics.length > 0 && diagnostics.every((d) => d.code === expected.error);
    return ok ? { detail: said } : { problem: `expected ${expected.error}`, detail: said || 'no error' };
  }
  if (!result) return { problem: 'expected a solid', detail: said };

  const { volume, bbox, solid } = result;
  const detail = `volume ${volume.toPrecision(12)}, expected ${expected.volume.toPrecision(12)}`;
  const open = closedProblem(solid);
  if (open) return { problem: open, detail };
  if (!(volume > 0)) return { problem: 'volume is not positive', detail };
  if (!(Math.abs(volume - expected.volume) <= 1e-3 * expected.volume)) return { problem: 'volume', detail };
  if (expected.area !== undefined) {
    const area = surfaceArea(solid);
    if (!(Math.abs(area - expected.area) <= 1e-3 * expected.area))
      return { problem: `surface area ${area}, expected ${expected.area}`, detail };
  }
  const [min, max] = expected.bbox;
  const tolerance = 1e-3 * Math.hypot(...max.map((c, k) => c - min[k]));
  const boxOk = [0, 1].every((s) =>
    [0, 1, 2].every((k) => Math.abs(bbox[s][k] - expected.bbox[s][k]) <= tolerance),
  );
  return boxOk ? { detail } : { problem: `bounding box ${JSON.stringify(bbox)}`, detail };
}

interface SolverCase {
  sketch: SketchFeature;
  edit: null | { id: string; set: object } | { add: SketchConstraint };
  expected: {
    status: 'solved' | 'conflicting';
    dof: number;
    redundant: string[];
    conflicting: string[];
    unchanged?: boolean;
    residual_limit: number;
    coordinates: Record<string, Record<string, number>>;
  };
}

const sameSet = (a: string[], b: string[]) => [...a].sort().join(' ') === [...b].sort().join(' ');

const wrong = (what: string, got: unknown, want: unknown): Outcome => ({
  problem: what,
  detail: `${JSON.stringify(got)}, expected ${JSON.stringify(want)}`,
});

function runSolverCase({ sketch, edit, expected }: SolverCase): Outcome {
  const set = <T extends { id: string }>(list: T[]) =>
    list.map((e) => (edit && 'set' in edit && e.id === edit.id ? { ...e, ...edit.set } : e));
  const edited: SketchFeature = {
    ...sketch,
    entities: set(sketch.entities),
    constraints: [...set(sketch.constraints ?? []), ...(edit && 'add' in edit ? [edit.add] : [])],
  };
  const before = JSON.stringify(edited);
  const solution = solve(edited);
  if (JSON.stringify(edited) !== before) return { problem: 'the sketch was changed in place', detail: '' };
  if (solution.status !== expected.status) return wrong('status', solution, expected.status);
  if (solution.status === 'conflicting') {
    if (!sameSet(solution.conflicting, expected.conflicting))
      return wrong('conflicting', solution.conflicting, expected.conflicting);
    return { detail: `conflicting: ${solution.conflicting.join(', ')}` };
  }
  if (solution.status !== 'solved') return wrong('status', solution, expected.status);

  const { worst, dof, redundant } = analyse(solution.sketch);
  if (!(worst <= Math.min(expected.residual_limit, SOLVED))) return wrong('residual', worst, SOLVED);
  if (dof !== expected.dof) return wrong('degrees of freedom', dof, expected.dof);
  if (!sameSet(redundant, expected.redundant)) return wrong('redundant', redundant, expected.redundant);
  const limit = expected.unchanged ? 0 : 1e-6;
  let numbers = 0;
  for (const [id, want] of Object.entries(expected.coordinates)) {
    const got = solution.sketch.entities.find((e) => e.id === id) as unknown as Record<string, number>;
    for (const [key, v] of Object.entries(want)) {
      numbers++;
      if (!(Math.abs(got[key] - v) <= limit)) return wrong(`${id}.${key}`, got[key], v);
    }
  }
  return { detail: `residual ${worst.toExponential(1)}, dof ${dof}, ${numbers} coordinates as expected` };
}

interface CornerCase {
  sketch: SketchFeature;
  operation: CornerOperation;
  expected:
    | { status: 'refused'; reason: string }
    | { status: 'done'; sketch: SketchFeature; dof: number; redundant: string[] };
  then?: Omit<SolverCase, 'sketch'>[];
}

/**
 * Gives new things in `got` the ids they have in `want`: points by their place, curves by their points. Things that
 * were there before keep theirs. What has no partner keeps its own id, and then fails the comparison.
 */
function withIdsOf(got: SketchFeature, want: SketchFeature, old: SketchFeature): SketchFeature {
  const was = new Set([...old.entities, ...(old.constraints ?? [])].map((e) => e.id));
  const name = new Map<string, string>();
  const to = (id: string) => name.get(id) ?? id;
  const added = want.entities.filter((e) => !was.has(e.id));
  for (const e of got.entities) {
    if (e.type !== 'point' || was.has(e.id)) continue;
    const near = added.filter((w) => w.type === 'point' && Math.hypot(w.x - e.x, w.y - e.y) <= 1e-9);
    if (near.length === 1) name.set(e.id, near[0].id);
  }
  const shape = (e: SketchEntity, of: (id: string) => string) => {
    const ends = endIds(e).map(of);
    // Which way a new line runs is free.
    return `${e.type} ${e.construction ?? false} ${e.type === 'line' ? ends.sort() : ends}`;
  };
  for (const e of got.entities) {
    if (e.type === 'point' || was.has(e.id)) continue;
    const twin = added.find((w) => w.type !== 'point' && shape(w, (id) => id) === shape(e, to));
    if (twin) name.set(e.id, twin.id);
  }
  const rename = (e: SketchEntity) =>
    Object.fromEntries(
      Object.entries(e).map(([k, v]) => [k, typeof v === 'string' && k !== 'type' ? to(v) : v]),
    ) as unknown as SketchEntity;
  const entities = got.entities.map(rename);
  const constraints = (got.constraints ?? []).map((k) => ({ ...k, refs: k.refs.map(to) }));
  const rule = (k: SketchConstraint) => `${k.type} ${k.refs} ${k.driving ?? true}`;
  for (const k of constraints)
    if (!was.has(k.id))
      k.id = (want.constraints ?? []).find((w) => !was.has(w.id) && rule(w) === rule(k))?.id ?? k.id;
  return { ...got, entities, constraints };
}

/** Compares two sketches in any order, with new coordinates and sizes to 1e-9. */
function sketchProblem(got: SketchFeature, want: SketchFeature, old: SketchFeature): Outcome | undefined {
  const was = new Map(old.entities.map((e) => [e.id, e]));
  const text = (e: object) =>
    JSON.stringify(
      Object.entries(e)
        .filter(([k]) => !['x', 'y', 'value'].includes(k))
        .sort(),
    );
  for (const key of ['entities', 'constraints'] as const) {
    const [ours, theirs] = [got[key] ?? [], want[key] ?? []];
    if (ours.length !== theirs.length) return wrong(`number of ${key}`, ours.length, theirs.length);
    for (const w of theirs) {
      const g = ours.find((e) => e.id === w.id);
      if (!g || text(g) !== text(w)) return wrong(`"${w.id}"`, g, w);
      const [a, b] = [g, w] as unknown as Record<string, number>[];
      const limit = was.get(w.id)?.type === 'point' ? 0 : 1e-9;
      for (const k of ['x', 'y', 'value'])
        if ((a[k] === undefined) !== (b[k] === undefined) || Math.abs((a[k] ?? 0) - (b[k] ?? 0)) > limit)
          return wrong(`"${w.id}"`, g, w);
    }
  }
  return undefined;
}

function runCornerCase({ sketch, operation, expected, then = [] }: CornerCase): Outcome {
  const before = JSON.stringify(sketch);
  const result = cutCorner(sketch, operation);
  if (JSON.stringify(sketch) !== before) return { problem: 'the sketch was changed in place', detail: '' };
  if (expected.status === 'refused') {
    if ('refused' in result && result.refused === expected.reason)
      return { detail: `refused: ${result.refused}` };
    return wrong('refusal', result, expected.reason);
  }
  if ('refused' in result) return wrong('status', result.refused, 'done');
  const got = withIdsOf(result.sketch, expected.sketch, sketch);
  const different = sketchProblem(got, expected.sketch, sketch);
  if (different) return different;
  const [was, now] = [analyse(sketch), analyse(got)];
  if (!now.solved) return wrong('residual', now.worst, SOLVED);
  if (now.dof !== expected.dof || was.dof !== now.dof) return wrong('dof', [was.dof, now.dof], expected.dof);
  if (!sameSet(now.redundant, expected.redundant))
    return wrong('redundant', now.redundant, expected.redundant);
  for (const [i, step] of then.entries()) {
    const { problem, detail } = runSolverCase({ sketch: got, ...step });
    if (problem) return { problem: `edit ${i + 1}: ${problem}`, detail };
  }
  return { detail: `dof ${now.dof}, ${then.length} later edits as expected` };
}

async function main(): Promise<number> {
  const folders = process.argv.length > 2 ? process.argv.slice(2).map((f) => resolve(f)) : allFolders();
  const evaluator = new Evaluator(await createManifoldKernel());
  const summary: string[] = [];
  let failures = 0;
  for (const folder of folders) {
    const names = listFixtures(folder);
    let failed = 0;
    for (const name of names) {
      const start = performance.now();
      const { problem, detail } = runFixture(folder, name, evaluator);
      const ms = (performance.now() - start).toFixed(1).padStart(6);
      if (problem) failed++;
      const label = `${basename(folder)}/${name}`;
      console.log(
        `${problem ? 'FAIL' : 'pass'} ${ms} ms  ${label}: ${problem ? `${problem}; ` : ''}${detail}`,
      );
    }
    failures += failed;
    const count = (folder: string) => names.filter((n) => n.startsWith(`${folder}/`)).length;
    const [invalid, refused] = [count('invalid'), count('refused')];
    let parts = invalid ? ` (${names.length - invalid} valid, ${invalid} invalid)` : '';
    if (refused) parts = ` (${names.length - refused} done, ${refused} refused)`;
    summary.push(`${basename(folder)}: ${names.length - failed} of ${names.length} fixtures passed${parts}`);
  }
  console.log(summary.join('\n'));
  return failures === 0 ? 0 : 1;
}

if (import.meta.main) {
  try {
    process.exitCode = await main();
  } catch (e) {
    console.error((e as Error).message);
    process.exitCode = 1;
  }
}
