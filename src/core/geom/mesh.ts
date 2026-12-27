import type { Vec3 } from '../doc/types.ts';

/** An indexed triangle mesh, counter-clockwise from outside. */
export interface Mesh {
  /** x, y, z per vertex. */
  positions: Float64Array;
  /** Three vertex indices per triangle. */
  triangles: Uint32Array;
}

/** A mesh that also knows which flat facet each triangle belongs to, and the name of each facet's face. */
export interface FacetedSolid extends Mesh {
  facetOfTriangle: Uint32Array;
  facetNames: string[];
  /** For each facet, the id of the round or bevel that made it, if one did. */
  facetRims?: (string | undefined)[];
}

export type Box3 = [Vec3, Vec3];

/** Undefined when every directed edge has exactly one opposite edge; otherwise says what is wrong. */
export function closedProblem(mesh: Mesh): string | undefined {
  const { triangles } = mesh;
  const vertexCount = mesh.positions.length / 3;
  // All edges, grouped by the vertex they start from: those of vertex v end at ends[first[v]..first[v + 1]].
  const first = new Uint32Array(vertexCount + 1);
  for (const v of triangles) first[v + 1]++;
  for (let v = 0; v < vertexCount; v++) first[v + 1] += first[v];
  const next = first.slice();
  const ends = new Uint32Array(triangles.length);
  for (let t = 0; t < triangles.length; t += 3)
    for (let e = 0; e < 3; e++) ends[next[triangles[t + e]]++] = triangles[t + ((e + 1) % 3)];

  for (let v = 0; v < vertexCount; v++) {
    const own = ends.subarray(first[v], first[v + 1]).sort();
    for (let i = 0; i < own.length; i++) {
      if (own[i] === v) return `a triangle uses vertex ${v} twice`;
      if (i > 0 && own[i] === own[i - 1]) return `edge ${v}-${own[i]} is used twice in the same direction`;
    }
  }
  for (let v = 0; v < vertexCount; v++)
    for (let i = first[v]; i < first[v + 1]; i++)
      if (!includes(ends, first[ends[i]], first[ends[i] + 1], v))
        return `edge ${v}-${ends[i]} has no opposite`;
  return undefined;
}

/** Binary search for `value` in the sorted part of the list from `low` up to, not including, `end`. */
function includes(list: Uint32Array, low: number, end: number, value: number): boolean {
  let high = end;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (list[middle] < value) low = middle + 1;
    else high = middle;
  }
  return low < end && list[low] === value;
}

/** Signed volume from tetrahedra to the first vertex, which keeps far-away solids accurate. */
export function volume(mesh: Mesh): number {
  const { positions: p, triangles: t } = mesh;
  if (t.length === 0) return 0;
  const [ox, oy, oz] = p;
  let six = 0;
  for (let i = 0; i < t.length; i += 3) {
    const a = 3 * t[i];
    const b = 3 * t[i + 1];
    const c = 3 * t[i + 2];
    const ax = p[a] - ox;
    const ay = p[a + 1] - oy;
    const az = p[a + 2] - oz;
    const bx = p[b] - ox;
    const by = p[b + 1] - oy;
    const bz = p[b + 2] - oz;
    const cx = p[c] - ox;
    const cy = p[c + 1] - oy;
    const cz = p[c + 2] - oz;
    six += ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
  }
  return six / 6;
}

/** Bounds of the vertices that triangles use. */
export function bounds(mesh: Mesh): Box3 {
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const v of mesh.triangles) {
    for (let k = 0; k < 3; k++) {
      const c = mesh.positions[3 * v + k];
      if (c < min[k]) min[k] = c;
      if (c > max[k]) max[k] = c;
    }
  }
  return [min, max];
}

export function surfaceArea(mesh: Mesh): number {
  const { positions: p, triangles: t } = mesh;
  let double = 0;
  for (let i = 0; i < t.length; i += 3) {
    const [a, b, c] = [3 * t[i], 3 * t[i + 1], 3 * t[i + 2]];
    const [ux, uy, uz] = [0, 1, 2].map((k) => p[b + k] - p[a + k]);
    const [vx, vy, vz] = [0, 1, 2].map((k) => p[c + k] - p[a + k]);
    double += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
  }
  return double / 2;
}
