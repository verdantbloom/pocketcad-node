import { finite, ID, ID_RULE, isObject, type Obj, type Report, segments, show } from '../doc/check.ts';
import type { SketchEntity } from '../doc/types.ts';
import { SAME } from './curves.ts';
import { type EntityKind, formOf, isKnown, letterOf } from './forms.ts';

const KINDS = new Set<unknown>(['point', 'line', 'circle', 'arc']);
const NAMES = { P: 'point', L: 'line', K: 'circle or arc' } as const;

function flag(o: Obj, key: string, report: Report): void {
  if (o[key] !== undefined && typeof o[key] !== 'boolean') report(`"${key}" must be true or false`);
}

/** Reports every fault of a sketch. Whether its outline is closed is not judged here, see profile.ts. */
export function checkSketch(f: Obj, report: Report): void {
  if (f.plane !== 'XY' && f.plane !== 'XZ' && f.plane !== 'YZ')
    report(`"plane" must be "XY", "XZ" or "YZ", not ${show(f.plane)}`, 'plane');
  if (f.offset !== undefined) finite(f, 'offset', report);

  const by = new Map<string, Obj>();
  const seen = new Set<string>();
  /** Checks one list. The callback gets a report that names the member. */
  const each = (key: string, noun: string, check: (o: Obj, say: Report) => void) => {
    const list = f[key];
    if (!Array.isArray(list)) {
      report(`"${key}" must be a list`, key);
      return;
    }
    list.forEach((o: unknown, i) => {
      if (!isObject(o)) {
        report(`${noun} number ${i + 1} must be an object`, key);
        return;
      }
      const { id } = o;
      const good = typeof id === 'string' && ID.test(id);
      const label = good ? `${noun} "${id}"` : `${noun} number ${i + 1}`;
      const say: Report = (message) => report(`${label}: ${message}`, key, good ? id : undefined);
      if (!good) say(`${ID_RULE}, not ${show(id)}`);
      else if (seen.has(id)) say('this id is used more than once in the sketch');
      else {
        seen.add(id);
        if (key === 'entities') by.set(id, o);
      }
      check(o, say);
    });
  };

  const later: (() => void)[] = [];
  each('entities', 'entity', (e, say) => {
    flag(e, 'construction', say);
    if (!KINDS.has(e.type)) say(`unknown entity type ${show(e.type)}`);
    else if (e.type === 'point') {
      finite(e, 'x', say);
      finite(e, 'y', say);
    } else later.push(() => checkCurve(e, by, say));
  });
  for (const check of later) check();
  if (f.constraints !== undefined) each('constraints', 'constraint', (k, say) => checkConstraint(k, by, say));
}

function checkCurve(e: Obj, by: Map<string, Obj>, say: Report): void {
  const end = (key: string): [number, number] | undefined => {
    const p = typeof e[key] === 'string' ? by.get(e[key]) : undefined;
    if (p?.type !== 'point') {
      say(`"${key}" must name a point of this sketch, not ${show(e[key])}`);
      return undefined;
    }
    // A bad coordinate has been reported at the point itself.
    return Number.isFinite(p.x) && Number.isFinite(p.y) ? [p.x as number, p.y as number] : undefined;
  };
  type Place = [number, number] | undefined;
  const apart = (p: Place, q: Place) => (p && q ? Math.hypot(p[0] - q[0], p[1] - q[1]) : undefined);

  if (e.type === 'line') {
    const length = apart(end('a'), end('b'));
    if (length !== undefined && length <= SAME) say('the line has no length');
    return;
  }
  const center = end('center');
  segments(e, e.type === 'arc' ? 1 : 3, say);
  if (e.type === 'circle') {
    const r = finite(e, 'r', say);
    if (r !== undefined && r <= SAME) say(`"r" must be greater than 0, not ${r}`);
    return;
  }
  const start = end('start');
  const stop = end('end');
  const r = apart(center, start);
  const r2 = apart(center, stop);
  const chord = apart(start, stop);
  if (r !== undefined && r <= SAME) say('the arc has no radius');
  else if (chord !== undefined && chord <= SAME)
    say('the arc starts and ends at the same place; a full turn is a circle');
  else if (r !== undefined && r2 !== undefined && Math.abs(r - r2) > SAME)
    say('"start" and "end" are not equally far from "center"');
}

function checkConstraint(k: Obj, by: Map<string, Obj>, say: Report): void {
  if (typeof k.type !== 'string') {
    say(`"type" must be text, not ${show(k.type)}`);
    return;
  }
  // A type from a newer app is kept as it is, whatever else it holds.
  if (!isKnown(k.type)) return;
  flag(k, 'driving', say);
  const form = formOf(k.type);
  if (form.value && k.driving !== false) {
    const v = finite(k, 'value', say);
    if (v !== undefined && form.value === 'positive' && v <= 0)
      say(`"value" must be greater than 0, not ${v}`);
  }

  const refs = Array.isArray(k.refs) ? k.refs : [];
  const unknown = refs.find((r) => typeof r !== 'string' || !by.has(r));
  if (unknown !== undefined) {
    say(`${show(unknown)} is not an entity of this sketch`);
    return;
  }
  const entities = refs.map((r: string) => by.get(r)!);
  if (new Set(refs).size !== refs.length) {
    say('it names the same entity twice');
    return;
  }
  if (!entities.every((e) => KINDS.has(e.type))) return; // reported at the entity
  const letters = entities.map((e) => letterOf(e.type as EntityKind)).join('');
  if (!form.refs.includes(letters)) {
    const options = form.refs.map((r) => [...r].map((c) => NAMES[c as keyof typeof NAMES]).join(' + '));
    say(`"${k.type}" needs ${options.join(', or ')}`);
    return;
  }
  if (k.type !== 'tangent') return;
  const [one, two] = entities.map((e) => endIds(e as unknown as SketchEntity));
  if (refs.length === 2) {
    const shared = one.find((p) => two.includes(p));
    if (shared !== undefined) say(`the two curves share an end point, so "refs" must name it as the third`);
  } else if (![...one, ...two].includes(refs[2]))
    say('the third entity must be an end point of one of the two curves');
}

/** The points where a line or an arc ends. A circle has none. */
export function endIds(e: SketchEntity): string[] {
  if (e.type === 'line') return [e.a, e.b];
  return e.type === 'arc' ? [e.start, e.end] : [];
}
