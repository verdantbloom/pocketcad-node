import type { Mesh } from '../../src/core/geom/mesh.ts';

/** Independent reader: uses only the file, and joins corners that have identical coordinates. */
export function readStl(bytes: Uint8Array): {
  header: string;
  count: number;
  normals: number[][];
  mesh: Mesh;
} {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const header = new TextDecoder('latin1').decode(bytes.subarray(0, 80));
  const count = view.getUint32(80, true);
  if (bytes.length !== 84 + 50 * count)
    throw new Error(`length ${bytes.length} does not fit ${count} triangles`);
  const index = new Map<string, number>();
  const positions: number[] = [];
  const triangles: number[] = [];
  const normals: number[][] = [];
  for (let t = 0; t < count; t++) {
    const at = 84 + 50 * t;
    const vec = (o: number) => [0, 4, 8].map((k) => view.getFloat32(at + o + k, true));
    normals.push(vec(0));
    for (const o of [12, 24, 36]) {
      const p = vec(o);
      const key = p.join();
      let i = index.get(key);
      if (i === undefined) {
        i = index.size;
        index.set(key, i);
        positions.push(...p);
      }
      triangles.push(i);
    }
  }
  return {
    header,
    count,
    normals,
    mesh: { positions: Float64Array.from(positions), triangles: Uint32Array.from(triangles) },
  };
}
