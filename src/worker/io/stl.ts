import { closedProblem, type Mesh } from '../../core/geom/mesh.ts';

/**
 * Binary STL: 80-byte header, triangle count, then 50 bytes per triangle. Little-endian float32,
 * millimetres. Refuses a mesh that is not closed rather than writing a file a slicer would choke on.
 */
export function writeStl(mesh: Mesh): Uint8Array<ArrayBuffer> {
  const problem = closedProblem(mesh);
  if (problem) throw new Error(`The solid is not closed, so no STL was written: ${problem}.`);
  const { positions: p, triangles } = mesh;
  const count = triangles.length / 3;
  const bytes = new Uint8Array(84 + 50 * count);
  const view = new DataView(bytes.buffer);
  const header = 'pocketcad binary STL, units: mm';
  for (let i = 0; i < header.length; i++) bytes[i] = header.charCodeAt(i);
  view.setUint32(80, count, true);

  let at = 84;
  const put = (v: number) => {
    if (!Number.isFinite(Math.fround(v))) throw new Error('The solid is too large for the STL format.');
    view.setFloat32(at, v, true);
    at += 4;
  };
  for (let t = 0; t < triangles.length; t += 3) {
    for (const c of triangleNormal(mesh, t)) put(c);
    for (let i = 0; i < 3; i++) for (let k = 0; k < 3; k++) put(p[3 * triangles[t + i] + k]);
    at += 2; // attribute byte count, always 0
  }
  return bytes;
}

/** Unit normal of the triangle whose indices start at `t`; zero when the triangle has no area. */
export function triangleNormal(mesh: Mesh, t: number): [number, number, number] {
  const { positions: p, triangles } = mesh;
  const a = 3 * triangles[t];
  const b = 3 * triangles[t + 1];
  const c = 3 * triangles[t + 2];
  const ux = p[b] - p[a];
  const uy = p[b + 1] - p[a + 1];
  const uz = p[b + 2] - p[a + 2];
  const vx = p[c] - p[a];
  const vy = p[c + 1] - p[a + 1];
  const vz = p[c + 2] - p[a + 2];
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const length = Math.hypot(nx, ny, nz);
  return length > 0 ? [nx / length, ny / length, nz / length] : [0, 0, 0];
}
