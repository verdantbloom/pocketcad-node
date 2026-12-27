import { expose, transfer } from 'comlink';
import wasmUrl from 'manifold-3d/manifold.wasm?url';
import type { PcadDocument } from '../core/doc/types.ts';
import type { GeometryWorker } from './api.ts';
import { displayMesh } from './display.ts';
import { Evaluator } from './eval/evaluator.ts';
import { writeStl } from './io/stl.ts';
import { createManifoldKernel } from './kernel/manifold.ts';

let evaluator: Promise<Evaluator> | undefined;

function getEvaluator(): Promise<Evaluator> {
  evaluator ??= createManifoldKernel(new URL(wasmUrl, self.location.href).href).then((k) => new Evaluator(k));
  return evaluator;
}

async function evaluate(doc: PcadDocument) {
  try {
    const evaluation = (await getEvaluator()).evaluate(doc);
    // A failure inside the kernel (such as running out of memory) can leave it broken. Start afresh.
    if (evaluation.diagnostics.some((d) => d.code === 'E_KERNEL')) evaluator = undefined;
    return evaluation;
  } catch (e) {
    evaluator = undefined;
    throw e;
  }
}

const api: GeometryWorker = {
  async ready() {
    await getEvaluator();
  },

  async rebuild(doc) {
    await getEvaluator();
    const start = performance.now();
    const { result, diagnostics, blocked } = await evaluate(doc);
    const mesh = result && displayMesh(result.solid, result.bbox);
    const milliseconds = performance.now() - start;
    if (!result || !mesh) return { diagnostics, blocked, milliseconds };
    const { volume, bbox, faces } = result;
    const { facetOfTriangle } = result.solid;
    const triangles = result.solid.triangles.length / 3;
    return transfer(
      {
        diagnostics,
        blocked,
        milliseconds,
        result: { volume, bbox, triangles, mesh, faces, facetOfTriangle },
      },
      [mesh.positions.buffer, mesh.normals.buffer, mesh.edges.buffer],
    );
  },

  async exportStl(doc) {
    const { result, diagnostics } = await evaluate(doc);
    if (!result) throw new Error(diagnostics.map((d) => d.message).join('\n'));
    const stl = writeStl(result.solid);
    return transfer(stl, [stl.buffer]);
  },
};

expose(api);
