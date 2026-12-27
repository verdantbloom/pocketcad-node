import { type Feature, inputsOf, type PcadDocument, type SketchFeature } from '../../core/doc/types.ts';
import type { Diagnostic } from '../../core/errors.ts';
import { transformMatrix } from '../../core/geom/matrix.ts';
import { type Box3, bounds, closedProblem, type FacetedSolid, volume } from '../../core/geom/mesh.ts';
import { box, cylinder, extrude, pad, sphere } from '../../core/geom/primitives.ts';
import { ProfileError } from '../../core/sketch/profile.ts';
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
    const sketches = new Map(doc.features.flatMap((f) => (f.type === 'sketch' ? [[f.id, f] as const] : [])));

    for (const f of doc.features) {
      // A sketch gives no solid. Its outline is worked out by the pads that use it.
      if (!needed.has(f.id) || f.type === 'sketch') continue;
      const sketch = f.type === 'pad' ? sketches.get(f.sketch) : undefined;
      const inputs = sketch ? [] : inputsOf(f).map((id) => done.get(id));
      if (inputs.includes(undefined)) {
        blocked.push(f.id);
        continue;
      }
      try {
        done.set(f.id, this.feature(f, inputs as Entry[], used, sketch));
      } catch (e) {
        diagnostics.push(
          sketch && e instanceof ProfileError ? profileError(f.id, sketch.id, e) : kernelError(f.id, e),
        );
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

  private feature(f: Feature, inputs: Entry[], used: Map<string, Entry>, sketch?: SketchFeature): Entry {
    // A boolean with one input is that input.
    if ('inputs' in f && inputs.length === 1) return inputs[0];
    const key = JSON.stringify([f.type, numbersOf(f), sketch && shapeOf(sketch), inputs.map((e) => e.id)]);
    let entry = used.get(key) ?? this.cache.get(key);
    if (!entry)
      entry = {
        id: this.nextId++,
        solid: this.build(
          f,
          inputs.map((e) => e.solid),
          sketch,
        ),
      };
    used.set(key, entry);
    return entry;
  }

  private build(f: Feature, inputs: Solid[], sketch?: SketchFeature): Solid {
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
      case 'pad':
        return kernel.polyhedron(pad(sketch!, f));
      case 'sketch':
        throw new Error('a sketch is not a solid');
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
    case 'pad':
      return [f.h, f.h2 ?? 0];
    default:
      return [];
  }
}

/** What of a sketch shapes a solid. Constraints and labels do not. */
function shapeOf(s: SketchFeature): unknown[] {
  return [
    s.plane,
    s.offset ?? 0,
    s.entities.map((e) => {
      if (e.type === 'point') return [e.id, e.x, e.y];
      if (e.construction) return e.id;
      if (e.type === 'line') return [e.id, e.a, e.b];
      if (e.type === 'circle') return [e.id, e.center, e.r, e.segments];
      return [e.id, e.center, e.start, e.end, e.segments];
    }),
  ];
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

function profileError(featureId: string, sketch: string, e: ProfileError): Diagnostic {
  return {
    severity: 'error',
    code: 'E_PROFILE',
    featureId,
    part: e.entity,
    message: `Feature "${featureId}": sketch "${sketch}" cannot be padded: ${e.message}.`,
  };
}

function kernelError(featureId: string, e: unknown): Diagnostic {
  const reason = e instanceof Error ? e.message : String(e);
  return { severity: 'error', code: 'E_KERNEL', featureId, message: `Feature "${featureId}": ${reason}` };
}
