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

export type Feature =
  BoxFeature | CylinderFeature | SphereFeature | ExtrudeFeature | TransformFeature | BooleanFeature;
export type FeatureType = Feature['type'];

/**
 * A validated version 1 document. This is the parsed JSON itself, so unknown fields simply stay on the
 * objects and are written back on save. Treat it as immutable: edits make copies.
 */
export interface PcadDocument {
  format: 'pocketcad';
  version: 1;
  name?: string;
  features: Feature[];
  root: string;
}

/** Ids of the features a feature is built from. */
export function inputsOf(f: Feature): string[] {
  if (f.type === 'transform') return [f.input];
  if (f.type === 'union' || f.type === 'subtract' || f.type === 'intersect') return f.inputs;
  return [];
}
