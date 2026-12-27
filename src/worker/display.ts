import type { Vec3 } from '../core/doc/types.ts';
import type { Box3, FacetedSolid } from '../core/geom/mesh.ts';
import { triangleNormal } from './io/stl.ts';

/** What the view needs to draw a solid. Coordinates are relative to `centre` to stay exact in float32. */
export interface DisplayMesh {
  centre: Vec3;
  /** Three unshared vertices per triangle, for flat shading. */
  positions: Float32Array<ArrayBuffer>;
  normals: Float32Array<ArrayBuffer>;
  /** Pairs of end points. */
  edges: Float32Array<ArrayBuffer>;
}

/**
 * Within one curved face, edges between facets that meet at less than this angle are not drawn. Otherwise
 * a sphere with many segments would be solid black. Edges between different faces are always drawn.
 */
const SMOOTH_COS = Math.cos((4 * Math.PI) / 180);
/** The steps of a round are drawn as one face, up to steps this large. */
const ROUND_COS = Math.cos((31 * Math.PI) / 180);
const FLAT_COS = 1 - 1e-10;

export function displayMesh(solid: FacetedSolid, bbox: Box3): DisplayMesh {
  const { positions: p, triangles, facetOfTriangle, facetNames, facetRims } = solid;
  const centre = [0, 1, 2].map((k) => (bbox[0][k] + bbox[1][k]) / 2) as Vec3;
  const positions = new Float32Array(3 * triangles.length);
  const normals = new Float32Array(3 * triangles.length);
  const unit = new Float64Array(triangles.length);
  for (let t = 0; t < triangles.length; t += 3) {
    const normal = triangleNormal(solid, t);
    unit.set(normal, t);
    for (let i = 0; i < 3; i++) {
      normals.set(normal, 3 * (t + i));
      for (let k = 0; k < 3; k++) positions[3 * (t + i) + k] = p[3 * triangles[t + i] + k] - centre[k];
    }
  }

  const leastCos = (f: number, g: number) => {
    if (facetNames[f] !== facetNames[g]) return FLAT_COS;
    return facetRims?.[f] !== undefined && facetRims[f] === facetRims[g] ? ROUND_COS : SMOOTH_COS;
  };
  const edges: number[] = [];
  const waiting = new Map<number, number>();
  const vertexCount = p.length / 3;
  for (let h = 0; h < triangles.length; h++) {
    const t = h - (h % 3);
    const a = triangles[h];
    const b = triangles[t + ((h + 1) % 3)];
    const opposite = waiting.get(b * vertexCount + a);
    if (opposite === undefined) {
      waiting.set(a * vertexCount + b, t);
      continue;
    }
    waiting.delete(b * vertexCount + a);
    const f = facetOfTriangle[t / 3];
    const g = facetOfTriangle[opposite / 3];
    if (f === g) continue;
    const cos =
      unit[t] * unit[opposite] + unit[t + 1] * unit[opposite + 1] + unit[t + 2] * unit[opposite + 2];
    if (cos > leastCos(f, g)) continue;
    for (const v of [a, b]) for (let k = 0; k < 3; k++) edges.push(p[3 * v + k] - centre[k]);
  }
  return { centre, positions, normals, edges: Float32Array.from(edges) };
}
