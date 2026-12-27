import Module, { type Manifold, type ManifoldToplevel } from 'manifold-3d';
import type { Mat4 } from '../../core/geom/matrix.ts';
import type { FacetedSolid } from '../../core/geom/mesh.ts';
import type { BooleanOp, Kernel, KernelMesh, Solid } from './port.ts';

class ManifoldKernel implements Kernel {
  private readonly wasm: ManifoldToplevel;
  private readonly solids = new Map<number, Manifold>();
  private nextId = 1;
  /** Every mesh handed in, by the id manifold reports for its triangles: which solid it is, and its faces. */
  private readonly origins = new Map<
    number,
    { solid: number } & Pick<FacetedSolid, 'facetNames' | 'facetRims'>
  >();

  constructor(wasm: ManifoldToplevel) {
    this.wasm = wasm;
  }

  polyhedron(solid: FacetedSolid): Solid {
    const original = this.wasm.Manifold.reserveIDs(1);
    const mesh = new this.wasm.Mesh64({
      numProp: 3,
      vertProperties: solid.positions,
      triVerts: solid.triangles,
      runIndex: Uint32Array.of(0, solid.triangles.length),
      runOriginalID: Uint32Array.of(original),
      faceID: solid.facetOfTriangle,
    });
    const handle = this.keep(new this.wasm.Manifold(mesh));
    const { facetNames, facetRims } = solid;
    this.origins.set(original, { solid: handle.id, facetNames, facetRims });
    return handle;
  }

  transform(solid: Solid, matrix: Mat4): Solid {
    return this.keep(this.get(solid).transform(matrix));
  }

  boolean(op: BooleanOp, operands: Solid[]): Solid {
    const parts = operands.map((s) => this.get(s));
    const { Manifold } = this.wasm;
    if (op === 'union') return this.keep(Manifold.union(parts));
    if (op === 'subtract') return this.keep(Manifold.difference(parts));
    return this.keep(Manifold.intersection(parts));
  }

  mesh(solid: Solid): KernelMesh {
    const m = this.get(solid).getMesh64();
    const vertexCount = m.vertProperties.length / m.numProp;

    // Manifold may list one corner several times and say which copies belong together. Join them.
    const target = Uint32Array.from({ length: vertexCount }, (_, i) => i);
    m.mergeFromVert.forEach((from, i) => {
      target[from] = m.mergeToVert[i];
    });
    const positions = new Float64Array(3 * vertexCount);
    for (let v = 0; v < vertexCount; v++)
      for (let k = 0; k < 3; k++) positions[3 * v + k] = m.vertProperties[m.numProp * v + k];

    const triangleCount = m.triVerts.length / 3;
    const facetOfTriangle = new Uint32Array(triangleCount);
    const facetNames: string[] = [];
    const facetRims: (string | undefined)[] = [];
    const facetSolids: number[] = [];
    for (let run = 0; run < m.runOriginalID.length; run++) {
      const origin = this.origins.get(m.runOriginalID[run]);
      const facets = new Map<number, number>();
      for (let t = m.runIndex[run] / 3; t < m.runIndex[run + 1] / 3; t++) {
        const source = m.faceID[t];
        let facet = facets.get(source);
        if (facet === undefined) {
          facet = facetNames.length;
          facets.set(source, facet);
          // The run keeps two copies of one solid apart, for example a box joined with itself moved.
          facetNames.push(`${run}/${origin?.facetNames[source] ?? '?'}`);
          facetRims.push(origin?.facetRims?.[source]);
          facetSolids.push(origin?.solid ?? 0);
        }
        facetOfTriangle[t] = facet;
      }
    }
    const triangles = m.triVerts.map((v) => target[v]);
    return { positions, triangles, facetOfTriangle, facetNames, facetRims, facetSolids };
  }

  free(solid: Solid): void {
    this.solids.get(solid.id)?.delete();
    this.solids.delete(solid.id);
  }

  private get(solid: Solid): Manifold {
    const m = this.solids.get(solid.id);
    if (!m) throw new Error('Internal error: this solid was already freed.');
    return m;
  }

  private keep(m: Manifold): Solid {
    // Booleans and transforms are lazy. Asking for the status runs them here, so that a failure is
    // reported on the feature that caused it.
    const status = m.status();
    if (status !== 'NoError') {
      m.delete();
      throw new Error(`the geometry kernel reported "${status}"`);
    }
    const id = this.nextId++;
    this.solids.set(id, m);
    return { id };
  }
}

/** `wasmUrl` is needed in the browser, where the bundler moves the file. Node finds it by itself. */
export async function createManifoldKernel(wasmUrl?: string): Promise<Kernel> {
  const wasm = await Module(wasmUrl === undefined ? undefined : { locateFile: () => wasmUrl });
  wasm.setup();
  return new ManifoldKernel(wasm);
}
