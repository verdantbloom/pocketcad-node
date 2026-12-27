import type { PadFeature, SketchFeature, Vec2 } from '../doc/types.ts';
import { toWorld } from '../sketch/curves.ts';
import { type Loop, profile } from '../sketch/profile.ts';
import { cosDeg, sinDeg } from './angle.ts';
import type { FacetedSolid } from './mesh.ts';
import { signedArea, triangulate } from './polygon.ts';

/** Collects vertices and flat facets, and gives each facet a face name. */
class Builder {
  private readonly positions: number[] = [];
  private readonly triangles: number[] = [];
  private readonly facetOfTriangle: number[] = [];
  private readonly facetNames: string[] = [];

  vertex(x: number, y: number, z: number): number {
    this.positions.push(x, y, z);
    return this.positions.length / 3 - 1;
  }

  /** One flat facet made of the given triangles, counter-clockwise from outside. */
  facet(name: string, triangles: number[][]): void {
    for (const t of triangles) {
      this.triangles.push(t[0], t[1], t[2]);
      this.facetOfTriangle.push(this.facetNames.length);
    }
    this.facetNames.push(name);
  }

  quad(name: string, a: number, b: number, c: number, d: number): void {
    this.facet(name, [
      [a, b, c],
      [a, c, d],
    ]);
  }

  done(): FacetedSolid {
    return {
      positions: Float64Array.from(this.positions),
      triangles: Uint32Array.from(this.triangles),
      facetOfTriangle: Uint32Array.from(this.facetOfTriangle),
      facetNames: this.facetNames,
    };
  }
}

/** Centred on x and y, from z = 0 to z. */
export function box(x: number, y: number, z: number): FacetedSolid {
  const b = new Builder();
  const v: number[] = [];
  for (const pz of [0, z])
    for (const [sx, sy] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ])
      v.push(b.vertex((sx * x) / 2, (sy * y) / 2, pz));
  b.quad('z-', v[0], v[3], v[2], v[1]);
  b.quad('z+', v[4], v[5], v[6], v[7]);
  b.quad('y-', v[0], v[1], v[5], v[4]);
  b.quad('x+', v[1], v[2], v[6], v[5]);
  b.quad('y+', v[2], v[3], v[7], v[6]);
  b.quad('x-', v[3], v[0], v[4], v[7]);
  return b.done();
}

/** A polygon (either winding) raised from z = 0 to z = h. `side` names the wall on edge i of the input. */
function prism(points: Vec2[], h: number, side: (edge: number) => string): FacetedSolid {
  const n = points.length;
  const reversed = signedArea(points) < 0;
  const ring = reversed ? [...points].reverse() : points;
  const b = new Builder();
  const bottom = ring.map(([x, y]) => b.vertex(x, y, 0));
  const top = ring.map(([x, y]) => b.vertex(x, y, h));
  const cap = triangulate(ring);
  b.facet(
    'bottom',
    cap.map(([i, j, k]) => [bottom[k], bottom[j], bottom[i]]),
  );
  b.facet(
    'top',
    cap.map(([i, j, k]) => [top[i], top[j], top[k]]),
  );
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    // Reversing the points also reverses the edges: edge i of the ring was edge n-2-i of the input.
    const edge = reversed ? (2 * n - 2 - i) % n : i;
    b.quad(side(edge), bottom[i], bottom[j], top[j], top[i]);
  }
  return b.done();
}

/**
 * The profile of a sketch, filled from h2 below its plane to h above it. Throws ProfileError when the sketch
 * has no closed outline.
 */
export function pad(sketch: SketchFeature, f: Pick<PadFeature, 'h' | 'h2'>): FacetedSolid {
  const offset = sketch.offset ?? 0;
  const [low, high] = [offset - (f.h2 ?? 0), offset + f.h];
  const b = new Builder();
  for (const { outer, holes } of profile(sketch)) {
    const loops: Loop[] = [outer, ...holes];
    const flat = loops.flatMap((loop) => loop.points);
    // The three sketch frames are right-handed, so counter-clockwise stays counter-clockwise.
    const [bottom, top] = [low, high].map((w) =>
      flat.map(([x, y]) => b.vertex(...toWorld(sketch.plane, x, y, w))),
    );
    const cap = triangulate(
      outer.points,
      holes.map((hole) => hole.points),
    );
    b.facet(
      'bottom',
      cap.map(([i, j, k]) => [bottom[k], bottom[j], bottom[i]]),
    );
    b.facet(
      'top',
      cap.map(([i, j, k]) => [top[i], top[j], top[k]]),
    );
    let first = 0;
    for (const { points, sources } of loops) {
      points.forEach((_, e) => {
        const i = first + e;
        const j = first + ((e + 1) % points.length);
        b.quad(`side:${sources[e]}`, bottom[i], bottom[j], top[j], top[i]);
      });
      first += points.length;
    }
  }
  return b.done();
}

export function extrude(points: Vec2[], h: number): FacetedSolid {
  return prism(points, h, (edge) => `side:${edge}`);
}

/** Regular prism on +Z; vertex k is at angle 360*k/n. */
export function cylinder(r: number, h: number, segments: number): FacetedSolid {
  const ring = Array.from({ length: segments }, (_, k): Vec2 => {
    const angle = (360 * k) / segments;
    return [r * cosDeg(angle), r * sinDeg(angle)];
  });
  return prism(ring, h, () => 'side');
}

/** UV sphere: n meridians, ceil(n/2) bands, single vertices at the poles. */
export function sphere(r: number, segments: number): FacetedSolid {
  const n = segments;
  const m = Math.ceil(n / 2);
  const b = new Builder();
  const north = b.vertex(0, 0, r);
  const rings: number[][] = [];
  for (let j = 1; j < m; j++) {
    const polar = (180 * j) / m;
    const a = r * sinDeg(polar);
    const z = r * cosDeg(polar);
    rings.push(
      Array.from({ length: n }, (_, k) => {
        const azimuth = (360 * k) / n;
        return b.vertex(a * cosDeg(azimuth), a * sinDeg(azimuth), z);
      }),
    );
  }
  const south = b.vertex(0, 0, -r);
  for (let k = 0; k < n; k++) {
    const l = (k + 1) % n;
    b.facet('surface', [[north, rings[0][k], rings[0][l]]]);
    for (let j = 0; j + 1 < rings.length; j++)
      b.quad('surface', rings[j][k], rings[j + 1][k], rings[j + 1][l], rings[j][l]);
    const last = rings[rings.length - 1];
    b.facet('surface', [[south, last[l], last[k]]]);
  }
  return b.done();
}
