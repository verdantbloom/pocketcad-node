import { type Chain, chainOf } from '../../core/doc/rims.ts';
import {
  type Feature,
  inputsOf,
  isPrism,
  isRim,
  type PcadDocument,
  type RimFeature,
  type SketchFeature,
} from '../../core/doc/types.ts';
import type { Diagnostic } from '../../core/errors.ts';
import { transformMatrix } from '../../core/geom/matrix.ts';
import { type Box3, bounds, closedProblem, type FacetedSolid, volume } from '../../core/geom/mesh.ts';
import { prism, sphere } from '../../core/geom/primitives.ts';
import { RimError, rimmed } from '../../core/geom/rims.ts';
import { ProfileError } from '../../core/sketch/profile.ts';
import type { Kernel, KernelMesh, Solid } from '../kernel/port.ts';

export interface Evaluation {
  /** Present when the root gave a closed, non-empty solid. */
  result?: { solid: FacetedSolid; volume: number; bbox: Box3; faces: Face[] };
  diagnostics: Diagnostic[];
  /** Features skipped because something they are built from failed. */
  blocked: string[];
}

/** Where a facet of the result comes from. */
export interface Face {
  /** Id of the box, sphere, pad or so whose face it is, or of the round or bevel that made it. */
  feature: string;
  name: string;
}

/** What a feature is made of besides other solids. */
interface Source {
  /** For a prism, or a round or bevel. */
  chain?: Chain;
  sketch?: SketchFeature;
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
    const owners = new Map<number, string>();
    const say = (d: Diagnostic) => {
      // Two chains that share a faulty part both say so.
      if (!diagnostics.some((o) => o.message === d.message)) diagnostics.push(d);
    };

    for (const f of doc.features) {
      // A sketch gives no solid. Its outline is worked out by the pads that use it.
      if (!needed.has(f.id) || f.type === 'sketch') continue;
      const inputs = solidInputs(f).map((id) => done.get(id));
      if (inputs.includes(undefined)) {
        blocked.push(f.id);
        continue;
      }
      const chain = chainOf(doc, f);
      const base = chain?.prism;
      const sketch = base?.type === 'pad' ? doc.features.find((g) => g.id === base.sketch) : undefined;
      try {
        const source = { chain, sketch: sketch as SketchFeature | undefined };
        const entry = this.feature(f, inputs as Entry[], used, source);
        done.set(f.id, entry);
        if (inputs.length === 0) owners.set(entry.solid.id, base?.id ?? f.id);
      } catch (e) {
        const d = diagnosticOf(f.id, e, base?.id, sketch?.id);
        say(d);
        if (d.featureId !== f.id) blocked.push(f.id);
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
      const result = { solid, volume: v, bbox: bounds(solid), faces: facesOf(solid, owners) };
      return { result, diagnostics, blocked };
    } catch (e) {
      diagnostics.push(kernelError(doc.root, e));
      return { diagnostics, blocked };
    }
  }

  private feature(f: Feature, inputs: Entry[], used: Map<string, Entry>, source: Source): Entry {
    // A boolean with one input is that input.
    if ('inputs' in f && inputs.length === 1) return inputs[0];
    // The ids are in the keys of prisms, so that every face of the result leads back to one feature.
    const parts = source.chain ? [source.chain.prism, ...source.chain.rims] : [f];
    const key = JSON.stringify([
      f.type,
      parts.map((p) => [source.chain && p.id, numbersOf(p)]),
      source.sketch && shapeOf(source.sketch),
      inputs.map((e) => e.id),
    ]);
    let entry = used.get(key) ?? this.cache.get(key);
    if (!entry)
      entry = {
        id: this.nextId++,
        solid: this.build(
          f,
          inputs.map((e) => e.solid),
          source,
        ),
      };
    used.set(key, entry);
    return entry;
  }

  private build(f: Feature, inputs: Solid[], { chain, sketch }: Source): Solid {
    const { kernel } = this;
    if (isPrism(f)) return kernel.polyhedron(prism(f, sketch));
    switch (f.type) {
      case 'round':
      case 'bevel':
        return kernel.polyhedron(rimmed(chain!, sketch));
      case 'sphere':
        return kernel.polyhedron(sphere(f.r, f.segments));
      case 'transform':
        return kernel.transform(inputs[0], transformMatrix(f.translate, f.rotate));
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
    case 'round':
      return ['round', ...edgesOf(f), f.r, f.segments];
    case 'bevel':
      return ['bevel', ...edgesOf(f), f.d, f.d2 ?? f.d];
    default:
      return [];
  }
}

const edgesOf = ({ at, loops, sides }: RimFeature) => [at, loops ?? null, sides ?? null];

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

/** The solids a feature is built from. A round or bevel is built from its prism anew, with all rims at once. */
function solidInputs(f: Feature): string[] {
  return f.type === 'pad' || isRim(f) ? [] : inputsOf(f);
}

function facesOf(solid: KernelMesh, owners: Map<number, string>): Face[] {
  return solid.facetNames.map((name, i) => ({
    feature: solid.facetRims?.[i] ?? owners.get(solid.facetSolids[i]) ?? '',
    name: name.replace(/^\d+\//, ''),
  }));
}

function reachable(doc: PcadDocument): Set<string> {
  const needed = new Set([doc.root]);
  // Inputs always come earlier, so one pass from the end finds everything.
  for (let i = doc.features.length - 1; i >= 0; i--) {
    const f = doc.features[i];
    if (needed.has(f.id)) for (const id of solidInputs(f)) needed.add(id);
  }
  return needed;
}

/** `prism` and `sketch` are the ids of what `featureId` is built on. */
function diagnosticOf(featureId: string, e: unknown, prism = featureId, sketch = ''): Diagnostic {
  if (e instanceof ProfileError)
    return {
      severity: 'error',
      code: 'E_PROFILE',
      featureId: prism,
      part: e.entity,
      message: `Feature "${prism}": sketch "${sketch}" cannot be padded: ${e.message}.`,
    };
  if (e instanceof RimError)
    return {
      severity: 'error',
      code: e.fault.why === 'lost' ? 'E_BROKEN_REF' : 'E_RIM',
      featureId: e.rim,
      rim: e.fault,
      message: `Feature "${e.rim}": ${e.message}.`,
    };
  return kernelError(featureId, e);
}

function kernelError(featureId: string, e: unknown): Diagnostic {
  const reason = e instanceof Error ? e.message : String(e);
  return { severity: 'error', code: 'E_KERNEL', featureId, message: `Feature "${featureId}": ${reason}` };
}
