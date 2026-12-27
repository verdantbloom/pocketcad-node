import type { Mat4 } from '../../core/geom/matrix.ts';
import type { FacetedSolid } from '../../core/geom/mesh.ts';

/** Opaque handle to a solid that lives inside the kernel. It means nothing outside the worker. */
export interface Solid {
  readonly id: number;
}

export interface KernelMesh extends FacetedSolid {
  /** For each facet, the `id` of the solid from `polyhedron` it comes from. */
  facetSolids: number[];
}

export type BooleanOp = 'union' | 'subtract' | 'intersect';

/**
 * The only view of a geometry kernel the evaluator has. Primitives are not here on purpose: the shared
 * format fixes their exact vertices, so core/geom builds them and hands them over as meshes.
 */
export interface Kernel {
  polyhedron(solid: FacetedSolid): Solid;
  transform(solid: Solid, matrix: Mat4): Solid;
  /** For subtract the first operand is the base. */
  boolean(op: BooleanOp, operands: Solid[]): Solid;
  /** An empty solid gives a mesh without triangles. Facet names survive transforms and booleans. */
  mesh(solid: Solid): KernelMesh;
  free(solid: Solid): void;
}
