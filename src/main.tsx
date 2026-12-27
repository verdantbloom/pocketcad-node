import { effect } from '@preact/signals';
import { render } from 'preact';
import { version } from '../package.json';
import { setUpFeedback } from './app/feedback.ts';
import { acceptDrops } from './app/files.ts';
import { geometry } from './app/geometry.ts';
import { marked } from './app/rims.ts';
import { doc, opened } from './app/store.ts';
import { App, followPicking, followSketch, handleKeys } from './ui/App.tsx';
import { toScreen } from './ui/sketch/screen.ts';
import './ui/style.css';
import { picture } from './ui/view.ts';
import { Viewport } from './view/viewport.ts';

function createView(): Viewport | undefined {
  try {
    return new Viewport();
  } catch {
    // No WebGL2. Everything but the picture still works.
    return undefined;
  }
}

const view = createView();
let shown: unknown;
let fitted = -1;
effect(() => {
  const g = geometry.value;
  const ids = marked.value;
  if (!view || g.state !== 'ready' || g.busy) return;
  const result = g.rebuild?.result;
  if (g.rebuild !== shown) {
    shown = g.rebuild;
    view.show(result?.mesh, result?.bbox);
  }
  if (result) view.mark((t) => ids.includes(result.faces[result.facetOfTriangle[t]].feature));
  if (result && fitted !== opened.value) {
    fitted = opened.value;
    view.setView('iso');
  }
});

render(<App view={view} />, document.getElementById('app')!);
if (view) {
  followSketch(view);
  followPicking(view);
}
handleKeys(view);
acceptDrops(document.body);
setUpFeedback(version, view?.drawnWith, view && (() => view.render()));

// Read-only numbers for the browser tests, which run against the real build. Only with ?test in the address.
if (new URLSearchParams(location.search).has('test')) {
  Object.assign(window, {
    __pocketcad: {
      frames: () => view?.frames ?? 0,
      camera: () => view && { ...view.camera },
      document: () => doc.value,
      geometry: () => geometry.value,
      /** Where a point of the model is in the window. */
      modelOnScreen: (x: number, y: number, z: number) => {
        if (!view) return undefined;
        const at = view.project([x, y, z]);
        const { left, top } = view.element.getBoundingClientRect();
        return { x: left + at.x, y: top + at.y };
      },
      /** Where a point of the open sketch is in the window. */
      onScreen: (x: number, y: number) => {
        const p = picture.value;
        if (!view || !p) return undefined;
        const at = toScreen(p, [x, y]);
        const { left, top } = view.element.getBoundingClientRect();
        return { x: left + at.x, y: top + at.y };
      },
    },
  });
}
