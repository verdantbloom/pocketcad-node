import type { Vec3 } from '../core/doc/types.ts';

/** Something laid over the view that takes the pointer first. Meanwhile a drag it does not want moves the view. */
export interface Guest {
  /** A finger or the left button went down. Returns whether a drag from here is for the guest. */
  press(at: Pointer, touch: boolean): boolean;
  drag(at: Pointer): void;
  release(at: Pointer): void;
  /** A second finger came down, or the system took the pointer away. */
  cancel(): void;
  tap(at: Pointer, touch: boolean): void;
  hover(at: Pointer | undefined): void;
}

/** What the pointer handling needs from the view. Positions are CSS pixels inside the element. */
export interface ControlTarget {
  /** Point on the model under the pointer, if there is one. */
  hit(x: number, y: number): Vec3 | undefined;
  /** Pivot for turning when nothing is under the pointer. */
  centre(): Vec3;
  orbit(dx: number, dy: number, pivot: Vec3): void;
  pan(dx: number, dy: number): void;
  zoom(factor: number, x: number, y: number): void;
  fit(): void;
  /** A click or tap without a drag. */
  tap(x: number, y: number): void;
  guest?: Guest;
}

export interface Pointer {
  x: number;
  y: number;
}

const MOUSE_SLOP = 4;
const TOUCH_SLOP = 10;
const DOUBLE_MS = 350;
const DOUBLE_DISTANCE = 30;

/**
 * Mouse: drag turns, Shift or Ctrl with a drag moves, the wheel zooms to the pointer, a double middle click
 * fits. Touch: one finger turns, two fingers move and pinch, a double tap on empty space fits.
 */
export function attachControls(el: HTMLElement, view: ControlTarget): void {
  const pointers = new Map<number, Pointer>();
  let start: Pointer = { x: 0, y: 0 };
  let drag: 'none' | 'waiting' | 'orbit' | 'pan' | 'pinch' | 'guest' = 'none';
  let guestWants = false;
  /** False once a second finger was down: then lifting the last one is not a tap. */
  let single = false;
  let pivot: Vec3 = [0, 0, 0];
  let lastTap = { time: -Infinity, x: 0, y: 0 };

  const at = (e: PointerEvent | WheelEvent): Pointer => {
    const r = el.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const pinch = () => {
    const [a, b] = [...pointers.values()];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, gap: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
  };

  el.addEventListener('pointerdown', (e) => {
    if (pointers.size >= 2) return;
    el.setPointerCapture(e.pointerId);
    const p = at(e);
    pointers.set(e.pointerId, p);
    if (pointers.size === 2) {
      if (drag === 'guest') view.guest?.cancel();
      drag = 'pinch';
      single = false;
      return;
    }
    drag = 'waiting';
    single = true;
    start = p;
    guestWants = isPlain(e) && !!view.guest?.press(p, e.pointerType !== 'mouse');
  });

  el.addEventListener('pointermove', (e) => {
    const previous = pointers.get(e.pointerId);
    const p = at(e);
    if (!previous) {
      if (pointers.size === 0) view.guest?.hover(p);
      return;
    }
    if (drag === 'pinch' && pointers.size === 2) {
      const before = pinch();
      pointers.set(e.pointerId, p);
      const after = pinch();
      view.pan(after.x - before.x, after.y - before.y);
      view.zoom(before.gap / after.gap, after.x, after.y);
      return;
    }
    if (drag === 'waiting') {
      const slop = e.pointerType === 'mouse' ? MOUSE_SLOP : TOUCH_SLOP;
      if (Math.hypot(p.x - start.x, p.y - start.y) < slop) return;
      if (view.guest) drag = guestWants && single ? 'guest' : 'pan';
      else drag = e.shiftKey || e.ctrlKey ? 'pan' : 'orbit';
      if (drag === 'orbit') pivot = view.hit(start.x, start.y) ?? view.centre();
    }
    if (drag === 'guest') view.guest?.drag(p);
    else if (drag === 'orbit') view.orbit(p.x - previous.x, p.y - previous.y, pivot);
    else if (drag === 'pan') view.pan(p.x - previous.x, p.y - previous.y);
    pointers.set(e.pointerId, p);
  });

  const release = (e: PointerEvent) => {
    if (!pointers.delete(e.pointerId)) return;
    if (drag === 'guest') {
      if (e.type === 'pointerup') view.guest?.release(at(e));
      else view.guest?.cancel();
    }
    if (drag === 'waiting' && e.type === 'pointerup') tap(e);
    drag = 'none';
    // The finger that stays down after a pinch goes on turning the model.
    const [rest] = pointers.values();
    if (rest) {
      drag = 'waiting';
      start = rest;
    }
  };
  el.addEventListener('pointerup', release);
  el.addEventListener('pointercancel', release);
  el.addEventListener('pointerleave', () => {
    if (pointers.size === 0) view.guest?.hover(undefined);
  });

  /** A finger, a pen, or the left button without a key that asks for something else. */
  function isPlain(e: PointerEvent): boolean {
    return e.pointerType !== 'mouse' || (e.button === 0 && !e.shiftKey && !e.ctrlKey);
  }

  function tap(e: PointerEvent): void {
    if (view.guest && e.button !== 1) {
      if (single && isPlain(e)) view.guest.tap(at(e), e.pointerType !== 'mouse');
      return;
    }
    const middle = e.pointerType === 'mouse' && e.button === 1;
    const p = at(e);
    if (single && isPlain(e)) view.tap(p.x, p.y);
    if (e.pointerType === 'mouse' && !middle) return;
    const near = Math.hypot(p.x - lastTap.x, p.y - lastTap.y) < DOUBLE_DISTANCE;
    const isDouble = near && e.timeStamp - lastTap.time < DOUBLE_MS;
    lastTap = isDouble ? { time: -Infinity, x: 0, y: 0 } : { time: e.timeStamp, ...p };
    if (isDouble && (middle || !view.hit(p.x, p.y))) view.fit();
  }

  el.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const pixels = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1);
      const p = at(e);
      view.zoom(Math.exp(Math.max(-400, Math.min(400, pixels)) * 0.0015), p.x, p.y);
    },
    { passive: false },
  );
  // Without these the middle button starts autoscroll and the right button opens a menu over the drag.
  el.addEventListener('mousedown', (e) => {
    if (e.button === 1) e.preventDefault();
  });
  el.addEventListener('contextmenu', (e) => e.preventDefault());
}
