export type Vec2 = [number, number];
export type Vec3 = [number, number, number];

export interface BoxFeature {
  id: string;
  type: 'box';
  x: number;
  y: number;
  z: number;
}
export interface CylinderFeature {
  id: string;
  type: 'cylinder';
  r: number;
  h: number;
  segments: number;
}
export interface SphereFeature {
  id: string;
  type: 'sphere';
  r: number;
  segments: number;
}
export interface ExtrudeFeature {
  id: string;
  type: 'extrude';
  points: Vec2[];
  h: number;
}
export interface TransformFeature {
  id: string;
  type: 'transform';
  input: string;
  translate: Vec3;
  rotate: Vec3;
}
export interface BooleanFeature {
  id: string;
  type: 'union' | 'subtract' | 'intersect';
  inputs: string[];
}

export type PlaneName = 'XY' | 'XZ' | 'YZ';

export interface PointEntity {
  id: string;
  type: 'point';
  x: number;
  y: number;
  construction?: boolean;
}
export interface LineEntity {
  id: string;
  type: 'line';
  a: string;
  b: string;
  construction?: boolean;
}
export interface CircleEntity {
  id: string;
  type: 'circle';
  center: string;
  r: number;
  segments: number;
  construction?: boolean;
}
/** Runs counter-clockwise from start to end. */
export interface ArcEntity {
  id: string;
  type: 'arc';
  center: string;
  start: string;
  end: string;
  segments: number;
  construction?: boolean;
}
export type SketchEntity = PointEntity | LineEntity | CircleEntity | ArcEntity;
export type CurveEntity = LineEntity | CircleEntity | ArcEntity;

/** `type` may be one this app does not know. Then nothing but `id` and `type` has been checked. */
export interface SketchConstraint {
  id: string;
  type: string;
  refs: string[];
  value?: number;
  driving?: boolean;
}
export interface SketchFeature {
  id: string;
  type: 'sketch';
  plane: PlaneName;
  offset?: number;
  entities: SketchEntity[];
  constraints?: SketchConstraint[];
}
/** Fills the heights from -h2 to +h along the normal of the sketch. */
export interface PadFeature {
  id: string;
  type: 'pad';
  sketch: string;
  h: number;
  h2?: number;
}

/**
 * Where a rim is: at the end at +h, at the end at -h2, or at the sketch plane. A mouth makes the solid wider from
 * below up to the plane, a foot from above down to it.
 */
export type RimPlace = 'top' | 'bottom' | 'mouth' | 'foot';
interface RimFields {
  id: string;
  /** A box, cylinder, extrude or pad, or an earlier rim on one. */
  input: string;
  at: RimPlace;
  /** Whole loops of a pad, by the id of any entity in them. With neither `loops` nor `sides` it is on all. */
  loops?: string[];
  /** Single walls. */
  sides?: string[];
}
export interface RoundFeature extends RimFields {
  type: 'round';
  r: number;
  /** Steps of the quarter circle. */
  segments: number;
}
export interface BevelFeature extends RimFields {
  type: 'bevel';
  /** Into the end face. */
  d: number;
  /** Along the wall. The same as `d` when it is missing. */
  d2?: number;
}
export type RimFeature = RoundFeature | BevelFeature;
/** What a rim can be on. */
export type PrismFeature = BoxFeature | CylinderFeature | ExtrudeFeature | PadFeature;

export type Feature =
  | BoxFeature
  | CylinderFeature
  | SphereFeature
  | ExtrudeFeature
  | TransformFeature
  | BooleanFeature
  | SketchFeature
  | PadFeature
  | RimFeature;
export type FeatureType = Feature['type'];

/**
 * A validated document. This is the parsed JSON itself, so unknown fields simply stay on the objects and are
 * written back on save. Treat it as immutable: edits make copies.
 */
export interface PcadDocument {
  format: 'pocketcad';
  version: 1 | 2;
  name?: string;
  /** Capabilities the file needs. It has a meaning in version 2 only. */
  requires?: string[];
  features: Feature[];
  root: string;
}

/** Ids of the features a feature is built from. */
export function inputsOf(f: Feature): string[] {
  if (f.type === 'transform' || isRim(f)) return [f.input];
  if (f.type === 'pad') return [f.sketch];
  if (f.type === 'union' || f.type === 'subtract' || f.type === 'intersect') return f.inputs;
  return [];
}

export function isRim(f: Feature): f is RimFeature {
  return f.type === 'round' || f.type === 'bevel';
}

export function isPrism(f: Feature): f is PrismFeature {
  return f.type === 'box' || f.type === 'cylinder' || f.type === 'extrude' || f.type === 'pad';
}

/** Everything but a sketch gives a solid. */
export function isSolid(f: Feature): boolean {
  return f.type !== 'sketch';
}
