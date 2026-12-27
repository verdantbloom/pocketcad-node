import { signal } from '@preact/signals';
import type { Guest } from '../view/controls.ts';
import type { Facing, Picture } from '../view/viewport.ts';
import type { S } from './strings.ts';

export type ViewName = keyof typeof S.views;

/** What the interface can ask of the 3D view. */
export interface ViewCommands {
  element: HTMLElement;
  gridStep: number;
  guest?: Guest;
  onPicture?: () => void;
  /** A click or tap: the number of the triangle under it, or undefined beside the solid. */
  onTap?: (triangle: number | undefined) => void;
  picture(): Picture | undefined;
  face(facing: Facing | undefined): void;
  fit(): void;
  setView(view: ViewName): void;
  setPerspective(on: boolean): void;
}

/** Where the open sketch is on the screen, or undefined when none is open. */
export const picture = signal<Picture | undefined>(undefined);
