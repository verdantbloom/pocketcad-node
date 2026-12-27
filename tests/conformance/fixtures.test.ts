import { basename } from 'node:path';
import { describe, expect, test } from 'vitest';
import { allFolders, listFixtures, runFixture } from '../../cli/conformance.ts';
import { Evaluator } from '../../src/worker/eval/evaluator.ts';
import { createManifoldKernel } from '../../src/worker/kernel/manifold.ts';

const evaluator = new Evaluator(await createManifoldKernel());

describe.each(allFolders().map((folder) => [basename(folder), folder]))('%s', (kind, folder) => {
  const names = listFixtures(folder);

  test.runIf(!['cad-v2-solve', 'cad-v2-corners'].includes(kind))('has valid and invalid fixtures', () => {
    expect(names.some((n) => n.startsWith('invalid/'))).toBe(true);
    expect(names.some((n) => !n.startsWith('invalid/'))).toBe(true);
  });

  test.each(names)('%s', (name) => {
    const { problem, detail } = runFixture(folder, name, evaluator);
    expect(problem, detail).toBeUndefined();
  });
});
