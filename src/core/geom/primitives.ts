import type { PlaneName, PrismFeature, SketchFeature, Vec2 } from '../doc/types.ts';
import { circleVertices, toWorld } from '../sketch/curves.ts';
import { type Loop, profile, type Region, reversed } from '../sketch/profile.ts';
import { cosDeg, sinDeg } from './angle.ts';
import type { FacetedSolid } from './mesh.ts';
import { signedArea, triangulate } from './polygon.ts';

/** Collects vertices and flat facets, and gives each facet a face name. */
class Builder {
  private readonly positions: number[] = [];
  private readonly triangles: number[] = [];
  private readonly facetOfTriangle: number[] = [];
  private readonly facetNames: string[] = [];
  private readonly facetRims: (string | undefined)[] = [];

  vertex(x: number, y: number, z: number): number {
    this.positions.push(x, y, z);
    return this.positions.length / 3 - 1;
  }

  /** One flat facet made of the given triangles, counter-clockwise from outside. */
  facet(name: string, triangles: number[][], rim?: string): void {
    for (const t of triangles) {
      this.triangles.push(t[0], t[1], t[2]);
      this.facetOfTriangle.push(this.facetNames.length);
    }
    this.facetNames.push(name);
    this.facetRims.push(rim);
  }

  quad(name: string, a: number, b: number, c: number, d: number, rim?: string): void {
    const halves = [
      [a, b, c],
      [a, c, d],
    ];
    this.facet(name, halves, rim);
  }

  done(): FacetedSolid {
    return {
      positions: Float64Array.from(this.positions),
      triangles: Uint32Array.from(this.triangles),
      facetOfTriangle: Uint32Array.from(this.facetOfTriangle),
      facetNames: this.facetNames,
      facetRims: this.facetRims,
    };
  }
}

/** A prism before it is made solid. Heights count from the plane of its sketch, or from z = 0. */
export interface Outline {
  /** Edges are named as in the `sides` of a round or bevel. */
  regions: Region[];
  low: number;
  high: number;
  plane: PlaneName;
  offset: number;
  /** Names of the faces at the two ends, and of the one on the wall of an edge. */
  bottom: string;
  top: string;
  wall: (edge: string) => string;
}

/** Throws ProfileError when the sketch of a pad has no closed outline. */
export function outlineOf(f: PrismFeature, sketch?: SketchFeature): Outline {
  const base = { low: 0, plane: 'XY', offset: 0, bottom: 'bottom', top: 'top' } as const;
  const wall = (edge: string) => `side:${edge}`;
  const one = (points: Vec2[], sources: string[]): Region[] => [{ outer: { points, sources }, holes: [] }];
  switch (f.type) {
    case 'pad': {
      if (!sketch) throw new Error('a pad needs its sketch');
      const { plane, offset = 0 } = sketch;
      return { ...base, regions: profile(sketch), low: -(f.h2 ?? 0), high: f.h, plane, offset, wall };
    }
    case 'box': {
      const [x, y] = [f.x / 2, f.y / 2];
      const corners: Vec2[] = [
        [-x, -y],
        [x, -y],
        [x, y],
        [-x, y],
      ];
      const regions = one(corners, ['y-', 'x+', 'y+', 'x-']);
      return { ...base, regions, high: f.z, bottom: 'z-', top: 'z+', wall: (edge) => edge };
    }
    case 'cylinder': {
      // Vertex k is at angle 360*k/n.
      const ring = circleVertices([0, 0], f.r, f.segments);
      const sources = ring.map(() => 'side');
      return { ...base, regions: one(ring, sources), high: f.h, wall: (edge) => edge };
    }
    case 'extrude': {
      // Edges are counted in the order the points are written, also when those run clockwise.
      const written: Loop = { points: f.points, sources: f.points.map((_, k) => String(k)) };
      const outer = signedArea(f.points) < 0 ? reversed(written) : written;
      return { ...base, regions: [{ outer, holes: [] }], high: f.h, wall };
    }
  }
}

/** All loops of an outline in one list: each outer loop, followed by its holes. */
export function loopsOf(outline: Outline): Loop[] {
  return outline.regions.flatMap(({ outer, holes }) => [outer, ...holes]);
}

/** One section of a prism, with its loops in the order of `loopsOf`. */
export interface Level {
  w: number;
  loops: Loop[];
}

/** For loop l, edge k and the layer above level i: the id of the round or bevel that made this face, if one did. */
type RimAt = (l: number, k: number, i: number) => string | undefined;

/** The solid between sections, from the lowest up. Each edge makes one flat face between two of them. */
export function stack(outline: Outline, levels: Level[], rimAt?: RimAt): FacetedSolid {
  const { regions, plane, offset, bottom, top, wall } = outline;
  const b = new Builder();
  // The three sketch frames are right-handed, so counter-clockwise stays counter-clockwise.
  const at = levels.map(({ w, loops }) =>
    loops.map(({ points }) => points.map(([x, y]) => b.vertex(...toWorld(plane, x, y, offset + w)))),
  );
  const [first, last] = [levels[0].loops, levels[levels.length - 1].loops];
  let l = 0;
  for (const { holes } of regions) {
    const [from, to] = [l, l + 1 + holes.length];
    // Each end gets triangles of its own: those of one section can overlap in another.
    const cap = (loops: Loop[]) => {
      const [outer, ...inner] = loops.slice(from, to).map((loop) => loop.points);
      return triangulate(outer, inner);
    };
    const [low, high] = [at[0], at[at.length - 1]].map((ids) => ids.slice(from, to).flat());
    const under = cap(first);
    const same = first.slice(from, to).every((loop, i) => loop === last[from + i]);
    b.facet(
      bottom,
      under.map(([i, j, k]) => [low[k], low[j], low[i]]),
    );
    b.facet(
      top,
      (same ? under : cap(last)).map(([i, j, k]) => [high[i], high[j], high[k]]),
    );
    l = to;
  }
  for (let i = 0; i + 1 < at.length; i++)
    at[i].forEach((lower, l) => {
      const upper = at[i + 1][l];
      lower.forEach((v, k) => {
        const next = (k + 1) % lower.length;
        const edge = first[l].sources[k];
        const rim = rimAt?.(l, k, i);
        b.quad(rim === undefined ? wall(edge) : `rim:${edge}`, v, lower[next], upper[next], upper[k], rim);
      });
    });
  return b.done();
}

/** A box, cylinder, extrude or pad without rounds and bevels. */
export function prism(f: PrismFeature, sketch?: SketchFeature): FacetedSolid {
  const outline = outlineOf(f, sketch);
  const loops = loopsOf(outline);
  return stack(outline, [
    { w: outline.low, loops },
    { w: outline.high, loops },
  ]);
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
