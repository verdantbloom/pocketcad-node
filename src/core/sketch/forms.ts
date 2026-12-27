/** What each constraint type may refer to, and what it needs as a value. */
export type EntityKind = 'point' | 'line' | 'circle' | 'arc';

/** P a point, L a line, K a circle or an arc. */
type Letter = 'P' | 'L' | 'K';

interface Form {
  refs: string[];
  value?: 'positive' | 'any';
}

export const FORMS = {
  coincident: { refs: ['PP'] },
  point_on: { refs: ['PL', 'PK'] },
  horizontal: { refs: ['L', 'PP'] },
  vertical: { refs: ['L', 'PP'] },
  parallel: { refs: ['LL'] },
  perpendicular: { refs: ['LL'] },
  equal: { refs: ['LL', 'KK'] },
  tangent: { refs: ['LK', 'KK', 'LKP', 'KKP'] },
  symmetric: { refs: ['PPL', 'PPP'] },
  midpoint: { refs: ['PL'] },
  fix: { refs: ['P'] },
  distance: { refs: ['PP', 'PL'], value: 'positive' },
  distance_x: { refs: ['PP'], value: 'any' },
  distance_y: { refs: ['PP'], value: 'any' },
  radius: { refs: ['K'], value: 'positive' },
  diameter: { refs: ['K'], value: 'positive' },
  angle: { refs: ['LL'], value: 'any' },
} satisfies Record<string, Form>;

export type ConstraintType = keyof typeof FORMS;
export const CONSTRAINT_TYPES = Object.keys(FORMS) as ConstraintType[];

export function isKnown(type: string): type is ConstraintType {
  return Object.hasOwn(FORMS, type);
}

export function formOf(type: ConstraintType): Form {
  return FORMS[type];
}

export function letterOf(kind: EntityKind): Letter {
  return kind === 'point' ? 'P' : kind === 'line' ? 'L' : 'K';
}
