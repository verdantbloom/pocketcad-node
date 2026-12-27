import { expect, test } from 'vitest';
import { fixturesFolder, listFixtures, runFixture } from '../../cli/conformance.ts';
import { Evaluator } from '../../src/worker/eval/evaluator.ts';
import { createManifoldKernel } from '../../src/worker/kernel/manifold.ts';

const folder = fixturesFolder();
const names = listFixtures(folder);
const evaluator = new Evaluator(await createManifoldKernel());

test('the folder has valid and invalid fixtures', () => {
  expect(names.some((n) => n.startsWith('invalid/'))).toBe(true);
  expect(names.some((n) => !n.startsWith('invalid/'))).toBe(true);
});

test.each(names)('%s', (name) => {
  const { problem, detail } = runFixture(folder, name, evaluator);
  expect(problem, detail).toBeUndefined();
});
