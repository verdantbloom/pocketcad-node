import { type Feature, inputsOf, type PcadDocument } from '../../core/doc/types.ts';
import type { Diagnostic } from '../../core/errors.ts';
import { transformMatrix } from '../../core/geom/matrix.ts';
import { type Box3, bounds, closedProblem, type FacetedSolid, volume } from '../../core/geom/mesh.ts';
import { box, cylinder, extrude, sphere } from '../../core/geom/primitives.ts';
import type { Kernel, Solid } from '../kernel/port.ts';

export interface Evaluation {
  /** Present when the root gave a closed, non-empty solid. */
  result?: { solid: FacetedSolid; volume: number; bbox: Box3 };
  diagnostics: Diagnostic[];
  /** Features skipped because something they are built from failed. */
  blocked: string[];
}

interface Entry {
  /** Stands for "this exact shape" in the keys of the features built on it. */
  id: number;
  solid: Solid;
}

/**
 * Evaluates documents and remembers solids between calls. A feature is looked up by its type, its numbers
 * and its inputs, so an edit recomputes only the changed feature and what is built on it.
 */
export class Evaluator {
  private readonly kernel: Kernel;
  private cache = new Map<string, Entry>();
  private nextId = 1;

  constructor(kernel: Kernel) {
    this.kernel = kernel;
  }

  /** The document must already be valid. Features the root does not need are skipped. */
  evaluate(doc: PcadDocument): Evaluation {
    const needed = reachable(doc);
    const done = new Map<string, Entry>();
    const used = new Map<string, Entry>();
    const diagnostics: Diagnostic[] = [];
    const blocked: string[] = [];

    for (const f of doc.features) {
      if (!needed.has(f.id)) continue;
      const inputs = inputsOf(f).map((id) => done.get(id));
      if (inputs.includes(undefined)) {
        blocked.push(f.id);
        continue;
      }
      try {
        done.set(f.id, this.feature(f, inputs as Entry[], used));
      } catch (e) {
        diagnostics.push(kernelError(f.id, e));
      }
    }

    for (const [key, entry] of this.cache) if (!used.has(key)) this.kernel.free(entry.solid);
    this.cache = used;

    const root = done.get(doc.root);
    if (!root) return { diagnostics, blocked };
    try {
      const solid = this.kernel.mesh(root.solid);
      const v = volume(solid);
      if (solid.triangles.length === 0 || v <= 0) {
        diagnostics.push({
          severity: 'error',
          code: 'E_EMPTY_RESULT',
          featureId: doc.root,
          message: `Feature "${doc.root}": the result is empty, nothing is left to show.`,
        });
        return { diagnostics, blocked };
      }
      const problem = Number.isFinite(v) ? closedProblem(solid) : 'its volume is too large to calculate';
      if (problem) throw new Error(`the result is not a usable solid: ${problem}`);
      return { result: { solid, volume: v, bbox: bounds(solid) }, diagnostics, blocked };
    } catch (e) {
      diagnostics.push(kernelError(doc.root, e));
      return { diagnostics, blocked };
    }
  }

  private feature(f: Feature, inputs: Entry[], used: Map<string, Entry>): Entry {
    // A boolean with one input is that input.
    if ('inputs' in f && inputs.length === 1) return inputs[0];
    const key = JSON.stringify([f.type, numbersOf(f), inputs.map((e) => e.id)]);
    let entry = used.get(key) ?? this.cache.get(key);
    if (!entry)
      entry = {
        id: this.nextId++,
        solid: this.build(
          f,
          inputs.map((e) => e.solid),
        ),
      };
    used.set(key, entry);
    return entry;
  }

  private build(f: Feature, inputs: Solid[]): Solid {
    const { kernel } = this;
    switch (f.type) {
      case 'box':
        return kernel.polyhedron(box(f.x, f.y, f.z));
      case 'cylinder':
        return kernel.polyhedron(cylinder(f.r, f.h, f.segments));
      case 'sphere':
        return kernel.polyhedron(sphere(f.r, f.segments));
      case 'extrude':
        return kernel.polyhedron(extrude(f.points, f.h));
      case 'transform':
        return kernel.transform(inputs[0], transformMatrix(f.translate, f.rotate));
      default:
        return kernel.boolean(f.type, inputs);
    }
  }
}

function numbersOf(f: Feature): unknown[] {
  switch (f.type) {
    case 'box':
      return [f.x, f.y, f.z];
    case 'cylinder':
      return [f.r, f.h, f.segments];
    case 'sphere':
      return [f.r, f.segments];
    case 'extrude':
      return [f.points, f.h];
    case 'transform':
      return [f.translate, f.rotate];
    default:
      return [];
  }
}

function reachable(doc: PcadDocument): Set<string> {
  const needed = new Set([doc.root]);
  // Inputs always come earlier, so one pass from the end finds everything.
  for (let i = doc.features.length - 1; i >= 0; i--) {
    const f = doc.features[i];
    if (needed.has(f.id)) for (const id of inputsOf(f)) needed.add(id);
  }
  return needed;
}

function kernelError(featureId: string, e: unknown): Diagnostic {
  const reason = e instanceof Error ? e.message : String(e);
  return { severity: 'error', code: 'E_KERNEL', featureId, message: `Feature "${featureId}": ${reason}` };
}
