/**
 * Runs every shared fixture and prints one line each. Exits 1 when any fails or none are found.
 * Usage: node cli/conformance.ts [folder]   (default: $POCKETCAD_FIXTURES, then ../fixtures/cad)
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseDocument } from '../src/core/doc/parse.ts';
import { PcadError } from '../src/core/errors.ts';
import { type Box3, closedProblem } from '../src/core/geom/mesh.ts';
import { Evaluator } from '../src/worker/eval/evaluator.ts';
import { createManifoldKernel } from '../src/worker/kernel/manifold.ts';

type Expected = { volume: number; bbox: Box3 } | { error: string };

export function fixturesFolder(): string {
  const fromEnv = process.env.POCKETCAD_FIXTURES;
  return fromEnv ? resolve(fromEnv) : fileURLToPath(new URL('../../fixtures/cad', import.meta.url));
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
  if (names.length === 0) throw new Error(`No fixtures in ${folder}.`);
  const expected = files.filter((f) => f.endsWith('.expected.json'));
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
    const ok = diagnostics.length > 0 && diagnostics.every((d) => d.code === expected.error);
    return ok ? { detail: said } : { problem: `expected ${expected.error}`, detail: said || 'no error' };
  }
  if (!result) return { problem: 'expected a solid', detail: said };

  const { volume, bbox, solid } = result;
  const detail = `volume ${volume.toPrecision(12)}, expected ${expected.volume.toPrecision(12)}`;
  const open = closedProblem(solid);
  if (open) return { problem: open, detail };
  if (!(volume > 0)) return { problem: 'volume is not positive', detail };
  if (!(Math.abs(volume - expected.volume) <= 1e-3 * expected.volume)) return { problem: 'volume', detail };
  const [min, max] = expected.bbox;
  const tolerance = 1e-3 * Math.hypot(...max.map((c, k) => c - min[k]));
  const boxOk = [0, 1].every((s) =>
    [0, 1, 2].every((k) => Math.abs(bbox[s][k] - expected.bbox[s][k]) <= tolerance),
  );
  return boxOk ? { detail } : { problem: `bounding box ${JSON.stringify(bbox)}`, detail };
}

async function main(): Promise<number> {
  const folder = process.argv[2] ? resolve(process.argv[2]) : fixturesFolder();
  const names = listFixtures(folder);
  const evaluator = new Evaluator(await createManifoldKernel());
  let failed = 0;
  for (const name of names) {
    const start = performance.now();
    const { problem, detail } = runFixture(folder, name, evaluator);
    const ms = (performance.now() - start).toFixed(1).padStart(6);
    if (problem) failed++;
    console.log(`${problem ? 'FAIL' : 'pass'} ${ms} ms  ${name}: ${problem ? `${problem}; ` : ''}${detail}`);
  }
  console.log(`${names.length - failed} of ${names.length} fixtures passed`);
  return failed === 0 ? 0 : 1;
}

if (import.meta.main) {
  try {
    process.exitCode = await main();
  } catch (e) {
    console.error((e as Error).message);
    process.exitCode = 1;
  }
}
