import { computed, effect, signal } from '@preact/signals';
import type { PlaneName, SketchConstraint, SketchFeature, Vec2 } from '../core/doc/types.ts';
import { type CornerOperation, type CornerRefusal, cornerAt, cutCorner } from '../core/sketch/corner.ts';
import {
  ARC_SEGMENTS,
  Drawing,
  drawArc,
  drawRectangle,
  flipArc,
  measure,
  moved,
  placeOf,
  pointsUsedBy,
  refsFor,
  remove,
  type Spot,
  toggleConstruction,
  withConstraint,
  withEntity,
} from '../core/sketch/edit.ts';
import { type ConstraintType, formOf, isKnown } from '../core/sketch/forms.ts';
import { analyse, hasUnknown, type SolveOptions, solve } from '../core/sketch/solver.ts';
import { addSketch, doc, editFeature, selectedId } from './store.ts';

export type Tool = 'select' | 'line' | 'rectangle' | 'circle' | 'arc' | 'point';

/** Why an edit was not made. `sketch` is the sketch as it would have been, to say things about. */
export type Refusal =
  | { why: 'conflicting'; ids: string[]; sketch: SketchFeature; asReference?: () => void }
  | { why: 'collapsed'; id: string; sketch: SketchFeature }
  | { why: 'invalid'; messages: string[] }
  | { why: 'corner'; reason: CornerRefusal }
  | { why: 'held' | 'same-place' | 'read-only' };

const editingId = signal<string | undefined>(undefined);

/** The sketch that is open for drawing. */
export const activeSketch = computed((): SketchFeature | undefined => {
  if (editingId.value !== selectedId.value) return undefined;
  const f = doc.value.features.find((f) => f.id === editingId.value);
  return f?.type === 'sketch' ? f : undefined;
});
/** While something is dragged: the sketch as it is at this moment. It is stored when the drag ends. */
export const dragged = signal<SketchFeature | undefined>(undefined);
export const shownSketch = computed(() => activeSketch.value && (dragged.value ?? activeSketch.value));
export const readOnly = computed(() => !!activeSketch.value && hasUnknown(activeSketch.value));
/** Degrees of freedom and so on; undefined while a constraint of an unknown type is in the way. */
export const analysis = computed(() =>
  activeSketch.value && !readOnly.value ? analyse(activeSketch.value) : undefined,
);

export const tool = signal<Tool>('select');
const picked = signal<string[]>([]);
/** Ids of selected entities and constraints, in the order they were picked. Undo can take some away. */
export const selection = computed(() => {
  const s = activeSketch.value;
  const all = new Set([...(s?.entities ?? []), ...(s?.constraints ?? [])].map((e) => e.id));
  return picked.value.filter((id) => all.has(id));
});
/** The two curves that are selected as a corner, directly or by the point where they meet. */
export const corner = computed(() => {
  const s = activeSketch.value;
  return s && !readOnly.value ? cornerAt(s, selection.value) : undefined;
});
const cutting = signal<{ type: CornerOperation['type']; size: number } | undefined>(undefined);
/** The round or bevel whose size is being asked for. */
export const cornerForm = computed(
  () => cutting.value && corner.value && { ...cutting.value, lines: corner.value },
);
/** Points of an unfinished line, circle, arc or rectangle. */
const started = signal<Spot[]>([]);
export const spots = computed(() => {
  const s = activeSketch.value;
  const exists = (spot: Spot) => !('id' in spot) || s?.entities.some((e) => e.id === spot.id);
  return s && started.value.every(exists) ? started.value : [];
});
/** Whether new curves are construction. */
export const drawConstruction = signal(false);
export const snapToGrid = signal(true);
/** The dimension whose number is being typed over the view. */
export const editedDimension = signal<string | undefined>(undefined);
export const refusal = signal<Refusal | undefined>(undefined);

function reset(): void {
  cutting.value = undefined;
  tool.value = 'select';
  picked.value = [];
  started.value = [];
  dragged.value = undefined;
  editedDimension.value = undefined;
  refusal.value = undefined;
  drawConstruction.value = false;
}

export function startSketch(plane: PlaneName, offset: number): void {
  reset();
  editingId.value = addSketch(plane, offset);
}

export function editSketch(id: string): void {
  reset();
  selectedId.value = id;
  editingId.value = id;
}

export function finishSketch(): void {
  reset();
  editingId.value = undefined;
}

export function chooseTool(next: Tool): void {
  tool.value = next;
  cutting.value = undefined;
  started.value = [];
  editedDimension.value = undefined;
  if (next !== 'select') picked.value = [];
}

/** Escape: gives up the unfinished shape, then the tool, then the selection. */
export function stepBack(): void {
  refusal.value = undefined;
  if (editedDimension.value) editedDimension.value = undefined;
  else if (cornerForm.value) cutting.value = undefined;
  else if (spots.value.length > 0) started.value = [];
  else if (tool.value !== 'select') tool.value = 'select';
  else picked.value = [];
}

export function select(ids: string[]): void {
  cutting.value = undefined;
  picked.value = ids;
}

export function togglePicked(id: string): void {
  cutting.value = undefined;
  picked.value = selection.value.includes(id)
    ? selection.value.filter((p) => p !== id)
    : [...selection.value, id];
}

/** Stores a sketch that needs no solving any more. */
function store(next: SketchFeature): Refusal | undefined {
  if (next === activeSketch.value) return undefined;
  const { entities, constraints } = next;
  const problems = editFeature(next.id, { entities, constraints });
  return problems.length > 0 ? { why: 'invalid', messages: problems.map((d) => d.message) } : undefined;
}

/** Solves the changed sketch and stores the result as one step, or says why it cannot be. */
function apply(next: SketchFeature, options?: SolveOptions): Refusal | undefined {
  if (hasUnknown(next)) return { why: 'read-only' };
  const solution = solve(next, options);
  if (solution.status === 'solved') return store(solution.sketch);
  if (solution.status === 'conflicting')
    return { why: 'conflicting', ids: solution.conflicting, sketch: next };
  return { why: 'collapsed', id: solution.entity, sketch: next };
}

/** Runs an edit and shows a refusal over the view. */
function attempt(edit: (s: SketchFeature) => Refusal | undefined): boolean {
  const s = activeSketch.value;
  if (!s) return false;
  const refused = edit(s);
  refusal.value = refused;
  return !refused;
}

// ---- drawing ----

const tidy = (v: number) => Number(v.toPrecision(12));

function gap(s: SketchFeature, a: Spot, b: Spot): number {
  const [p, q] = [placeOf(s, a), placeOf(s, b)];
  return Math.hypot(p[0] - q[0], p[1] - q[1]);
}

/** Takes one more point of the shape being drawn, and stores the shape when it is complete. */
export function place(spot: Spot): void {
  const s = activeSketch.value;
  if (!s) return;
  if (readOnly.value) {
    refusal.value = { why: 'read-only' };
    return;
  }
  const all = [...spots.value, spot];
  const construction = drawConstruction.value;
  const finish = (next: SketchFeature) => {
    started.value = [];
    attempt(() => apply(next));
  };
  if (tool.value === 'point') {
    if (!('id' in spot)) finish(drawPoint(s, spot));
    return;
  }
  // The same place twice makes nothing. For a chain of lines it is the end.
  const previous = spots.value.at(-1);
  if (previous && gap(s, previous, spot) < 1e-3) {
    if (tool.value === 'line') started.value = [];
    return;
  }
  started.value = all;
  if (tool.value === 'line' && all.length === 2) drawLine(s, all[0], spot, construction);
  else if (tool.value === 'circle' && all.length === 2) {
    const d = new Drawing(s);
    d.circle(d.point(all[0]), tidy(gap(s, all[0], spot)), construction);
    finish(d.done());
  } else if (tool.value === 'rectangle' && all.length === 2) {
    const [[x0, y0], [x1, y1]] = all.map((spot) => placeOf(s, spot));
    if (Math.abs(x1 - x0) < 1e-3 || Math.abs(y1 - y0) < 1e-3) started.value = [all[0]];
    else finish(drawRectangle(s, all[0], spot, construction));
  } else if (tool.value === 'arc' && all.length === 3) {
    if (gap(s, all[0], spot) < 1e-3) started.value = all.slice(0, 2);
    else finish(drawArc(s, all[0], all[1], spot, construction));
  }
}

function drawPoint(s: SketchFeature, spot: Spot): SketchFeature {
  const d = new Drawing(s);
  d.point(spot);
  return d.done();
}

/** One line of a chain. A level or upright one gets the constraint for it, unless it follows already. */
function drawLine(s: SketchFeature, from: Spot, to: Spot, construction: boolean): void {
  const d = new Drawing(s);
  const [a, b] = [d.point(from), d.point(to)];
  const line = d.line(a, b, construction);
  let next = d.done();
  const [p, q] = [placeOf(s, from), placeOf(s, to)];
  const type = p[1] === q[1] ? 'horizontal' : p[0] === q[0] ? 'vertical' : undefined;
  if (type) {
    const held = new Drawing(next);
    const k = held.constrain(type, [line]);
    if (!analyse(held.done()).redundant.includes(k)) next = held.done();
  }
  const done = attempt(() => apply(next));
  // Back at a point that was there: the outline is closed, or joins something.
  started.value = done && !('id' in to) ? [{ id: b }] : [];
}

// ---- dragging ----

export interface Drag {
  move(dx: number, dy: number, snap: (p: Vec2) => Vec2): void;
  end(): void;
  cancel(): void;
}

/** Starts moving an entity by hand. Undefined when it cannot move. */
export function startDrag(id: string, at: Vec2): Drag | undefined {
  const start = activeSketch.value;
  const e = start?.entities.find((e) => e.id === id);
  if (!start || !e || !analysis.value || analysis.value.dof === 0) return undefined;
  const constraints = (start.constraints ?? []).filter((k) => k.driving !== false);
  const fixed = new Set(constraints.filter((k) => k.type === 'fix').map((k) => k.refs[0]));
  const sized = constraints.some((k) => (k.type === 'radius' || k.type === 'diameter') && k.refs[0] === id);
  const resize = e.type === 'circle' && !sized ? e : undefined;
  const points = resize ? [] : (e.type === 'point' ? [id] : pointsUsedBy(e)).filter((p) => !fixed.has(p));
  if (!resize && points.length === 0) return undefined;
  const homes = points.map((p) => placeOf(start, { id: p }));
  const centre = resize && placeOf(start, { id: resize.center });
  let last = start;
  return {
    move(dx, dy, snap) {
      let next: SketchFeature;
      if (resize && centre) {
        const r = Math.hypot(at[0] + dx - centre[0], at[1] + dy - centre[1]);
        next = moved(last, new Map(), { id, r: Math.max(snap([r, 0])[0], 1e-3) });
      } else {
        const [hx, hy] = homes[0];
        const [x, y] = snap([hx + dx, hy + dy]);
        next = moved(last, new Map(points.map((p, i) => [p, [homes[i][0] + x - hx, homes[i][1] + y - hy]])));
      }
      // Where the constraints cannot follow, it stays at the last place where they could.
      const solution = solve(next, { held: resize ? [id] : points, before: last });
      if (solution.status !== 'solved') return;
      last = solution.sketch;
      dragged.value = last;
    },
    end() {
      dragged.value = undefined;
      if (last !== start && farthest(start, last) > 1e-9) refusal.value = store(last);
    },
    cancel() {
      dragged.value = undefined;
    },
  };
}

function farthest(a: SketchFeature, b: SketchFeature): number {
  let most = 0;
  a.entities.forEach((e, i) => {
    const f = b.entities[i];
    if (e.type === 'point' && f.type === 'point') most = Math.max(most, Math.hypot(e.x - f.x, e.y - f.y));
    if (e.type === 'circle' && f.type === 'circle') most = Math.max(most, Math.abs(e.r - f.r));
  });
  return most;
}

// ---- constraints ----

/** What the selection would be constrained by, for each type that fits it. */
export function choices(types: ConstraintType[]): { type: ConstraintType; refs: string[] }[] {
  const s = activeSketch.value;
  if (!s || readOnly.value) return [];
  const entities = new Set(s.entities.map((e) => e.id));
  if (!selection.value.every((id) => entities.has(id))) return [];
  return types.flatMap((type) => {
    const refs = refsFor(s, type, selection.value);
    return refs ? [{ type, refs }] : [];
  });
}

export function constrain(type: ConstraintType, refs: string[], driving = true): void {
  const s = activeSketch.value;
  if (!s) return;
  const measured = measure(s, type, refs);
  const value = measured === undefined ? undefined : tidy(measured);
  if (driving && formOf(type).value === 'positive' && !(value! > 1e-9)) {
    refusal.value = { why: 'same-place' };
    return;
  }
  const d = new Drawing(s);
  const id = d.constrain(type, refs, driving ? value : undefined, driving);
  const done = attempt(() => {
    const refused = apply(d.done());
    if (refused?.why === 'conflicting') refused.asReference = () => constrain(type, refs, false);
    return refused;
  });
  if (!done) return;
  picked.value = [];
  if (value !== undefined && driving) editedDimension.value = id;
}

export function setValue(id: string, value: number): Refusal | undefined {
  const s = activeSketch.value;
  return s && apply(withConstraint(s, id, { value }));
}

/** Turns a constraint into a reference that holds nothing, or back. It then starts from what is there. */
export function setDriving(k: SketchConstraint, driving: boolean): void {
  if (!isKnown(k.type)) return;
  const type = k.type;
  attempt((s) => {
    const measured = driving ? measure(s, type, k.refs) : undefined;
    const value = measured === undefined ? {} : { value: tidy(measured) };
    if (driving && formOf(type).value === 'positive' && !(measured! > 1e-9)) return { why: 'same-place' };
    return apply(withConstraint(s, k.id, { driving, ...value }));
  });
}

// ---- corners ----

const operation = (type: CornerOperation['type'], lines: [string, string], size: number): CornerOperation =>
  type === 'fillet' ? { type, lines, r: size, segments: ARC_SEGMENTS } : { type, lines, d: size };

/** Asks for the size, starting with one that fits. When the corner itself is the trouble, says so at once. */
export function startCorner(type: CornerOperation['type']): void {
  const [s, lines] = [activeSketch.value, corner.value];
  if (!s || !lines) return;
  const reasonAt = (size: number) => {
    const result = cutCorner(s, operation(type, lines, size));
    return 'refused' in result ? result.refused : undefined;
  };
  const size = [5, 2, 1, 0.5, 0.2, 0.1].find((size) => reasonAt(size) !== 'size') ?? 1;
  const reason = reasonAt(size);
  const hopeless = reason !== undefined && reason !== 'size';
  refusal.value = hopeless ? { why: 'corner', reason } : undefined;
  cutting.value = hopeless ? undefined : { type, size };
}

export function cancelCorner(): void {
  cutting.value = undefined;
  refusal.value = undefined;
}

/** Makes the arc or line and the constraints that hold it, as one step. */
export function finishCorner(operation: CornerOperation): void {
  const done = attempt((s) => {
    const result = cutCorner(s, operation);
    return 'refused' in result ? { why: 'corner', reason: result.refused } : store(result.sketch);
  });
  if (done) select([]);
}

// ---- the rest ----

/** Deleting always works: when what is left has no solution either, nothing moves. */
export function deleteItems(ids: string[]): void {
  attempt((s) => {
    const known = (s.constraints ?? []).filter((k) => isKnown(k.type)).map((k) => k.id);
    const kept = new Set([...s.entities.map((e) => e.id), ...known]);
    // What an unknown constraint refers to is unknown too, so only that constraint itself may go.
    if (hasUnknown(s) && ids.some((id) => kept.has(id))) return { why: 'read-only' };
    const next = remove(s, ids);
    if (hasUnknown(next)) return store(next);
    return apply(next) && store(next);
  });
}

export function deleteSelection(): void {
  if (selection.value.length > 0) deleteItems(selection.value);
}

/** With curves selected, changes them. Otherwise it is about the curves drawn from now on. */
export function switchConstruction(): void {
  const s = activeSketch.value;
  const ids = new Set(selection.value);
  if (!s?.entities.some((e) => ids.has(e.id) && e.type !== 'point')) {
    drawConstruction.value = !drawConstruction.value;
    return;
  }
  attempt((s) => apply(toggleConstruction(s, ids)));
}

export function flip(id: string): void {
  attempt((s) => apply(flipArc(s, id)));
}

/** Types a new coordinate, radius or number of segments. */
export function setEntity(id: string, field: string, value: number): Refusal | undefined {
  const s = activeSketch.value;
  if (!s) return undefined;
  const refused = apply(withEntity(s, id, { [field]: value }), { held: [id], before: s });
  if (refused) return refused;
  const e = activeSketch.value?.entities.find((e) => e.id === id) as unknown as Record<string, number>;
  return Math.abs(e[field] - value) > 1e-6 ? { why: 'held' } : undefined;
}

// Selecting another step, opening another file or undoing the new sketch leaves it for good.
effect(() => {
  if (editingId.value === undefined || activeSketch.value) return;
  reset();
  editingId.value = undefined;
});
