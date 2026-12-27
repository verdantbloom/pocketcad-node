import { signal } from '@preact/signals';
import {
  activeSketch,
  chooseTool,
  type Drag,
  place,
  select,
  selection,
  snapToGrid,
  spots,
  startDrag,
  togglePicked,
  tool,
} from '../../app/sketch.ts';
import type { SketchFeature, Vec2 } from '../../core/doc/types.ts';
import { placeOf, type Spot } from '../../core/sketch/edit.ts';
import { entitiesAt } from '../../core/sketch/pick.ts';
import type { Guest } from '../../view/controls.ts';
import type { Picture } from '../../view/viewport.ts';
import { picture } from '../view.ts';
import { fromScreen, onGrid, type Point, stepOf } from './screen.ts';

/** Where the next point of the shape would go, for the preview. */
export const nextSpot = signal<Spot | undefined>(undefined);
/** What a click would pick. */
export const underPointer = signal<string | undefined>(undefined);

const reach = (p: Picture, touch: boolean) => (touch ? 22 : 9) / p.scale;

function snapped(p: Picture, at: Vec2): Vec2 {
  if (!snapToGrid.value) return [Number(at[0].toPrecision(12)), Number(at[1].toPrecision(12))];
  const step = stepOf(p);
  return [onGrid(at[0], step), onGrid(at[1], step)];
}

const isPoint = (s: SketchFeature, id: string | undefined) =>
  s.entities.some((e) => e.id === id && e.type === 'point');

/** A point that is there already, else a place level with or above the last one, else a place on the grid. */
function spotAt(s: SketchFeature, view: Picture, at: Point, touch: boolean): Spot {
  const p = fromScreen(view, at);
  const [hit] = entitiesAt(s, p, reach(view, touch));
  if (isPoint(s, hit)) return { id: hit };
  let [x, y] = snapped(view, p);
  const last = spots.value.at(-1);
  if (last && tool.value === 'line') {
    const [lx, ly] = placeOf(s, last);
    const near = 7 / view.scale;
    if (Math.abs(p[0] - lx) < near) x = lx;
    if (Math.abs(p[1] - ly) < near) y = ly;
  }
  return { x, y };
}

/** Mouse and touch while a sketch is open. */
export function sketchPointer(): Guest {
  let from: Point = { x: 0, y: 0 };
  let byTouch = false;
  let moving: Drag | undefined;
  /** True when this drag set the first point of the shape itself. */
  let began = false;

  const drop = () => {
    moving = undefined;
    began = false;
  };
  return {
    press(at, touch) {
      drop();
      const s = activeSketch.value;
      const view = picture.value;
      if (!s || !view) return false;
      from = at;
      byTouch = touch;
      if (tool.value !== 'select') return true;
      const p = fromScreen(view, at);
      const [hit] = entitiesAt(s, p, reach(view, touch));
      moving = hit === undefined ? undefined : startDrag(hit, p);
      return moving !== undefined;
    },
    drag(at) {
      const s = activeSketch.value;
      const view = picture.value;
      if (!s || !view) return;
      if (moving) {
        moving.move((at.x - from.x) / view.scale, (from.y - at.y) / view.scale, (p) => snapped(view, p));
        return;
      }
      if (tool.value === 'select') return;
      if (!began && spots.value.length === 0 && tool.value !== 'point') {
        began = true;
        place(spotAt(s, view, from, byTouch));
      }
      nextSpot.value = spotAt(s, view, at, byTouch);
    },
    release(at) {
      const s = activeSketch.value;
      const view = picture.value;
      if (moving) moving.end();
      else if (s && view && tool.value !== 'select') place(spotAt(s, view, at, byTouch));
      nextSpot.value = undefined;
      drop();
    },
    cancel() {
      moving?.cancel();
      if (began) chooseTool(tool.value);
      nextSpot.value = undefined;
      drop();
    },
    tap(at, touch) {
      const s = activeSketch.value;
      const view = picture.value;
      if (!s || !view) return;
      nextSpot.value = undefined;
      if (tool.value !== 'select') {
        place(spotAt(s, view, at, touch));
        return;
      }
      const hits = entitiesAt(s, fromScreen(view, at), reach(view, touch));
      if (hits.length === 0) {
        select([]);
        return;
      }
      // Two points in one place: the second click takes the other one.
      const [first] = hits;
      const taken = selection.value;
      const other = hits.find((id) => {
        if (!isPoint(s, id) || !isPoint(s, first) || taken.includes(id)) return false;
        const [p, q] = [placeOf(s, { id }), placeOf(s, { id: first })];
        return Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-3;
      });
      togglePicked(other ?? first);
    },
    hover(at) {
      const s = activeSketch.value;
      const view = picture.value;
      const drawing = tool.value !== 'select';
      nextSpot.value = at && s && view && drawing ? spotAt(s, view, at, false) : undefined;
      underPointer.value =
        at && s && view && !drawing ? entitiesAt(s, fromScreen(view, at), reach(view, false))[0] : undefined;
    },
  };
}
