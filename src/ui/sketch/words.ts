import type { Refusal } from '../../app/sketch.ts';
import type { SketchConstraint, SketchFeature } from '../../core/doc/types.ts';
import { measure } from '../../core/sketch/edit.ts';
import { formOf, isKnown } from '../../core/sketch/forms.ts';
import { short } from '../format.ts';
import { S } from '../strings.ts';

/**
 * What an entity is called on the screen: its kind and its number among those, such as "line 2". Ids are not
 * shown, because they come from the file and the picture in a feedback report is public.
 */
export function nameOf(sketch: SketchFeature, id: string): string {
  const e = sketch.entities.find((e) => e.id === id);
  if (!e) return '?';
  const same = sketch.entities.filter((f) => f.type === e.type);
  return `${S.entity[e.type]} ${same.indexOf(e) + 1}`;
}

/** The size a constraint holds, or measures when it is a reference. */
export function sizeOf(sketch: SketchFeature, k: SketchConstraint): string | undefined {
  if (!isKnown(k.type) || !formOf(k.type).value) return undefined;
  const value = k.driving === false ? measure(sketch, k.type, k.refs)! : k.value!;
  return `${short(value)}${k.type === 'angle' ? S.degrees : ` ${S.mm}`}`;
}

/** Such as "Distance 40 mm: point 1, point 2". */
export function describe(sketch: SketchFeature, k: SketchConstraint): string {
  if (!isKnown(k.type)) return S.unknownConstraint;
  const size = sizeOf(sketch, k);
  const parts = k.refs.map((id) => nameOf(sketch, id)).join(', ');
  return `${S.constraints[k.type]}${size ? ` ${size}` : ''}: ${parts}`;
}

export function describeAll(sketch: SketchFeature, ids: string[]): string[] {
  return (sketch.constraints ?? []).filter((k) => ids.includes(k.id)).map((k) => describe(sketch, k));
}

/** Messages from core quote ids. Puts the names used on the screen in their place. */
export function withNames(sketch: SketchFeature, message: string): string {
  return message.replace(/(?:(?:line|arc|circle|point) )?"([^"]*)"/g, (all, id: string) =>
    sketch.entities.some((e) => e.id === id) ? nameOf(sketch, id) : all,
  );
}

export function explain(r: Refusal): { title: string; lines: string[] } {
  switch (r.why) {
    case 'conflicting':
      return { title: S.refusal.conflicting, lines: describeAll(r.sketch, r.ids) };
    case 'collapsed':
      return { title: S.refusal.collapsed(nameOf(r.sketch, r.id)), lines: [] };
    case 'invalid':
      return { title: S.refusal.invalid, lines: r.messages };
    case 'corner':
      return { title: S.cornerRefusals[r.reason], lines: [] };
    default:
      return { title: S.refusal[r.why], lines: [] };
  }
}

/** The same in one string, for below a field. */
export function explainShort(r: Refusal | undefined): string[] {
  if (!r) return [];
  const { title, lines } = explain(r);
  return [[title, lines.join('; ')].filter(Boolean).join(' ')];
}
