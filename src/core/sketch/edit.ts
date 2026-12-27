import type {
  ArcEntity,
  CurveEntity,
  LineEntity,
  PlaneName,
  SketchConstraint,
  SketchEntity,
  SketchFeature,
  Vec2,
} from '../doc/types.ts';
import { SAME } from './curves.ts';
import { type ConstraintType, formOf, isKnown, letterOf } from './forms.ts';
import { endIds } from './validate.ts';

export const CIRCLE_SEGMENTS = 64;
export const ARC_SEGMENTS = 16;

/** The end of something being drawn: a point that is there already, or a place for a new one. */
export type Spot = { id: string } | { x: number; y: number };

/** An empty sketch with a fixed point at its origin, because the format has no origin of its own. */
export function newSketch(id: string, plane: PlaneName, offset: number): SketchFeature {
  return {
    id,
    type: 'sketch',
    plane,
    offset,
    entities: [{ id: 'origin', type: 'point', x: 0, y: 0 }],
    constraints: [{ id: 'fix1', type: 'fix', refs: ['origin'] }],
  };
}

/** Collects additions to a sketch. Every id it gives is new. */
export class Drawing {
  private readonly used: Set<string>;
  private readonly entities: SketchEntity[];
  private readonly constraints: SketchConstraint[];
  private readonly base: SketchFeature;

  constructor(sketch: SketchFeature) {
    this.base = sketch;
    this.entities = [...sketch.entities];
    this.constraints = [...(sketch.constraints ?? [])];
    this.used = new Set([...this.entities, ...this.constraints].map((e) => e.id));
  }

  private freshId(prefix: string): string {
    let n = 1;
    while (this.used.has(`${prefix}${n}`)) n++;
    this.used.add(`${prefix}${n}`);
    return `${prefix}${n}`;
  }

  point(at: Spot): string {
    if ('id' in at) return at.id;
    const id = this.freshId('p');
    this.entities.push({ id, type: 'point', x: at.x, y: at.y });
    return id;
  }

  line(a: string, b: string, construction = false): string {
    const id = this.freshId('l');
    this.entities.push({ id, type: 'line', a, b, ...(construction && { construction }) });
    return id;
  }

  circle(center: string, r: number, construction = false): string {
    const id = this.freshId('c');
    this.entities.push({
      id,
      type: 'circle',
      center,
      r,
      segments: CIRCLE_SEGMENTS,
      ...(construction && { construction }),
    });
    return id;
  }

  arc(center: string, start: string, end: string, construction = false, segments = ARC_SEGMENTS): string {
    const id = this.freshId('a');
    this.entities.push({
      id,
      type: 'arc',
      center,
      start,
      end,
      segments,
      ...(construction && { construction }),
    });
    return id;
  }

  constrain(type: ConstraintType, refs: string[], value?: number, driving = true): string {
    const id = this.freshId('k');
    this.constraints.push({
      id,
      type,
      refs,
      ...(value !== undefined && { value }),
      ...(!driving && { driving }),
    });
    return id;
  }

  /** Lets a line end in another point. */
  moveEnd(id: string, from: string, to: string): void {
    const i = this.entities.findIndex((e) => e.id === id);
    const e = this.entities[i];
    if (e.type === 'line') this.entities[i] = { ...e, ...(e.a === from ? { a: to } : { b: to }) };
  }

  /** Before a line is cut short: what is about its full length goes over to a construction line of that length. */
  keepFullSide(line: LineEntity): void {
    const aboutLength = (k: SketchConstraint) =>
      (k.type === 'equal' || k.type === 'midpoint') && k.refs.includes(line.id);
    if (!this.constraints.some(aboutLength)) return;
    const full = this.line(line.a, line.b, true);
    this.constraints.forEach((k, i) => {
      if (aboutLength(k))
        this.constraints[i] = { ...k, refs: k.refs.map((id) => (id === line.id ? full : id)) };
    });
  }

  done(): SketchFeature {
    return { ...this.base, entities: this.entities, constraints: this.constraints };
  }
}

export function placeOf(sketch: SketchFeature, at: Spot): Vec2 {
  if (!('id' in at)) return [at.x, at.y];
  const p = sketch.entities.find((e) => e.id === at.id);
  if (p?.type !== 'point') throw new Error('not a point');
  return [p.x, p.y];
}

/** The rectangle between two opposite corners, held upright by four constraints. */
export function drawRectangle(
  sketch: SketchFeature,
  from: Spot,
  to: Spot,
  construction = false,
): SketchFeature {
  const [x0, y0] = placeOf(sketch, from);
  const [x1, y1] = placeOf(sketch, to);
  const d = new Drawing(sketch);
  const corners = [d.point(from), d.point({ x: x1, y: y0 }), d.point(to), d.point({ x: x0, y: y1 })];
  corners.forEach((p, i) => {
    const line = d.line(p, corners[(i + 1) % 4], construction);
    d.constrain(i % 2 === 0 ? 'horizontal' : 'vertical', [line]);
  });
  return d.done();
}

/** Arc from `from` to the direction of `to`. An existing end point is held together by a constraint. */
export function drawArc(
  sketch: SketchFeature,
  center: Spot,
  from: Spot,
  to: Spot,
  construction = false,
): SketchFeature {
  const [cx, cy] = placeOf(sketch, center);
  const [x0, y0] = placeOf(sketch, from);
  const [x1, y1] = placeOf(sketch, to);
  const r = Math.hypot(x0 - cx, y0 - cy);
  const far = Math.hypot(x1 - cx, y1 - cy);
  const d = new Drawing(sketch);
  const ends = [d.point(center), d.point(from)];
  if (Math.abs(far - r) <= SAME / 10) {
    d.arc(ends[0], ends[1], d.point(to), construction);
    return d.done();
  }
  const end = d.point({ x: cx + ((x1 - cx) * r) / far, y: cy + ((y1 - cy) * r) / far });
  d.arc(ends[0], ends[1], end, construction);
  if ('id' in to) d.constrain('coincident', [end, to.id]);
  return d.done();
}

export function pointsUsedBy(e: SketchEntity): string[] {
  if (e.type === 'circle') return [e.center];
  return e.type === 'arc' ? [e.center, ...endIds(e)] : endIds(e);
}

/**
 * Takes entities and constraints out, with the curves that lose a point, the points only those curves used
 * unless they are fixed, and the constraints on anything that is gone.
 */
export function remove(sketch: SketchFeature, ids: Iterable<string>): SketchFeature {
  const gone = new Set(ids);
  const constraints = sketch.constraints ?? [];
  for (const e of sketch.entities) if (pointsUsedBy(e).some((p) => gone.has(p))) gone.add(e.id);
  const keep = new Set([
    ...sketch.entities.filter((e) => !gone.has(e.id)).flatMap(pointsUsedBy),
    ...constraints.filter((k) => k.type === 'fix').flatMap((k) => k.refs),
  ]);
  for (const e of sketch.entities)
    if (gone.has(e.id)) for (const p of pointsUsedBy(e)) if (!keep.has(p)) gone.add(p);
  return {
    ...sketch,
    entities: sketch.entities.filter((e) => !gone.has(e.id)),
    constraints: constraints.filter(
      (k) => !gone.has(k.id) && !(isKnown(k.type) && k.refs.some((r) => gone.has(r))),
    ),
  };
}

export function withEntity(sketch: SketchFeature, id: string, fields: object): SketchFeature {
  return {
    ...sketch,
    entities: sketch.entities.map((e) => (e.id === id ? ({ ...e, ...fields } as SketchEntity) : e)),
  };
}

export function withConstraint(sketch: SketchFeature, id: string, fields: object): SketchFeature {
  return {
    ...sketch,
    constraints: (sketch.constraints ?? []).map((k) => (k.id === id ? { ...k, ...fields } : k)),
  };
}

/** Turns construction on for the given curves, or off when all of them have it. */
export function toggleConstruction(sketch: SketchFeature, ids: Set<string>): SketchFeature {
  const curves = sketch.entities.filter((e) => ids.has(e.id) && e.type !== 'point');
  const construction = !curves.every((e) => e.construction);
  return {
    ...sketch,
    entities: sketch.entities.map((e) => (curves.includes(e) ? { ...e, construction } : e)),
  };
}

/** Moves points by a distance, or sets the size of a circle. */
export function moved(
  sketch: SketchFeature,
  points: Map<string, Vec2>,
  circle?: { id: string; r: number },
): SketchFeature {
  return {
    ...sketch,
    entities: sketch.entities.map((e) => {
      const at = points.get(e.id);
      if (at && e.type === 'point') return { ...e, x: at[0], y: at[1] };
      return circle && e.id === circle.id && e.type === 'circle' ? { ...e, r: circle.r } : e;
    }),
  };
}

/** The other part of the same circle. */
export function flipArc(sketch: SketchFeature, id: string): SketchFeature {
  const e = sketch.entities.find((e) => e.id === id) as ArcEntity;
  return withEntity(sketch, id, { start: e.end, end: e.start });
}

function orders<T>(list: T[]): T[][] {
  if (list.length < 2) return [list];
  return list.flatMap((x, i) => orders(list.toSpliced(i, 1)).map((rest) => [x, ...rest]));
}

/**
 * The selected entities in an order the constraint takes, as close to the order of selection as it can be, or
 * undefined when they do not fit. For a tangent at a joint the common end point is added.
 * One line stands for its two ends where a distance is asked for.
 */
export function refsFor(
  sketch: SketchFeature,
  type: ConstraintType,
  selected: string[],
): string[] | undefined {
  if (selected.length === 0 || selected.length > 3) return undefined;
  const by = new Map(sketch.entities.map((e) => [e.id, e]));
  const only = selected.length === 1 ? by.get(selected[0]) : undefined;
  if (only?.type === 'line' && type.startsWith('distance')) return [only.a, only.b];
  const letters = (ids: string[]) => ids.map((id) => letterOf(by.get(id)!.type)).join('');
  const refs = orders(selected).find((ids) => formOf(type).refs.includes(letters(ids)));
  if (!refs || type !== 'tangent') return refs;
  const [one, two] = refs.slice(0, 2).map((id) => endIds(by.get(id)!));
  if (refs.length === 3) return [...one, ...two].includes(refs[2]) ? refs : undefined;
  const at = (id: string) => placeOf(sketch, { id });
  const joint = one.find((p) =>
    two.some((q) => p === q || Math.hypot(at(p)[0] - at(q)[0], at(p)[1] - at(q)[1]) <= SAME),
  );
  return joint === undefined ? refs : [...refs, joint];
}

/** What a constraint with a value measures at the stored coordinates, in its unit. */
export function measure(sketch: SketchFeature, type: ConstraintType, refs: string[]): number | undefined {
  if (!formOf(type).value) return undefined;
  const by = new Map(sketch.entities.map((e) => [e.id, e]));
  const at = (id: string) => placeOf(sketch, { id });
  const line = (id: string) => {
    const e = by.get(id) as Extract<CurveEntity, { type: 'line' }>;
    const [a, b] = [at(e.a), at(e.b)];
    return { a, d: [b[0] - a[0], b[1] - a[1]] };
  };
  if (type === 'radius' || type === 'diameter') {
    const e = by.get(refs[0])!;
    const r = e.type === 'circle' ? e.r : distance(at((e as ArcEntity).center), at((e as ArcEntity).start));
    return type === 'radius' ? r : 2 * r;
  }
  if (type === 'angle') {
    const [{ d: u }, { d: v }] = refs.map(line);
    return (Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1]) * 180) / Math.PI;
  }
  const p = at(refs[0]);
  if (by.get(refs[1])!.type === 'line') {
    const { a, d } = line(refs[1]);
    return Math.abs(d[0] * (p[1] - a[1]) - d[1] * (p[0] - a[0])) / Math.hypot(d[0], d[1]);
  }
  const q = at(refs[1]);
  if (type === 'distance_x') return q[0] - p[0];
  return type === 'distance_y' ? q[1] - p[1] : distance(p, q);
}

function distance(p: Vec2, q: Vec2): number {
  return Math.hypot(q[0] - p[0], q[1] - p[1]);
}
