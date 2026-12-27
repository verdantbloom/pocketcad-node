import { effect, signal, untracked } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { feedbackIsOpen, openFeedback } from '../app/feedback.ts';
import { chooseFile, exportStl, save, startNew } from '../app/files.ts';
import { geometry } from '../app/geometry.ts';
import { picking, stopPicking, tapFace } from '../app/rims.ts';
import {
  activeSketch,
  chooseTool,
  deleteSelection,
  dragged,
  finishSketch,
  stepBack,
  switchConstruction,
  type Tool,
} from '../app/sketch.ts';
import { canRedo, canUndo, changed, doc, notice, redo, renameDocument, undo } from '../app/store.ts';
import { findFeature } from '../core/doc/edit.ts';
import { boundsOf } from '../core/sketch/pick.ts';
import { FeatureList } from './FeatureList.tsx';
import { short } from './format.ts';
import { PropertyPanel } from './PropertyPanel.tsx';
import { Quoted } from './Quoted.tsx';
import { PickBar, rimFault } from './Rims.tsx';
import { ChoiceBar, RefusalMessage, ToolBar } from './sketch/Bars.tsx';
import { Drawing } from './sketch/Drawing.tsx';
import { SketchPanel } from './sketch/Panel.tsx';
import { sketchPointer } from './sketch/pointer.ts';
import { stepOf } from './sketch/screen.ts';
import { S } from './strings.ts';
import { picture, type ViewCommands, type ViewName } from './view.ts';

const dialog = signal<'none' | 'help' | 'about'>('none');
const perspective = signal(false);
/** On a phone, which panel is slid up over the view. */
const sheet = signal<'none' | 'features' | 'properties'>('none');

const VIEW_KEYS: Record<string, ViewName> = {
  '0': 'iso',
  '1': 'front',
  '2': 'back',
  '3': 'left',
  '4': 'right',
  '5': 'top',
  '6': 'bottom',
};

const TOOL_KEYS: Record<string, Tool> = {
  v: 'select',
  l: 'line',
  r: 'rectangle',
  c: 'circle',
  a: 'arc',
  p: 'point',
};

/** Keys that mean something only while a sketch is open. Returns whether this was one. */
function sketchKey(key: string): boolean {
  if (key === 'Escape') stepBack();
  else if (key === 'Delete' || key === 'Backspace') deleteSelection();
  else if (key.toLowerCase() === 'x') switchConstruction();
  else if (TOOL_KEYS[key.toLowerCase()]) chooseTool(TOOL_KEYS[key.toLowerCase()]);
  else return false;
  return true;
}

/** True while a field holds text that has not been applied. Then undo belongs to the field. */
function isTyping(): boolean {
  const field = document.activeElement;
  if (field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement) {
    if (field.classList.contains('name')) return field.value !== (doc.value.name ?? '');
    return field.dataset.dirty === 'true' || field.closest('.dimension-input') !== null;
  }
  return false;
}

/** Looks at the open sketch, and goes back when it is finished. */
export function followSketch(view: ViewCommands): void {
  const pointer = sketchPointer();
  let shownId: string | undefined;
  let shownPlane: string | undefined;
  const show = () => {
    picture.value = view.picture();
  };
  effect(() => {
    const s = activeSketch.value;
    const plane = s?.plane;
    const id = s?.id;
    untracked(() => {
      if (id === shownId && plane === shownPlane) return;
      [shownId, shownPlane] = [id, plane];
      view.guest = plane && pointer;
      view.onPicture = plane && show;
      view.face(plane && { plane, box: () => boundsOf(activeSketch.value!, 100) });
      show();
      // On a phone the panels cover the drawing. After it, the next thing is to pad it.
      sheet.value = plane ? 'none' : 'properties';
    });
  });
}

/** Takes taps on the solid while edges are chosen, and gets the panels of a phone out of the way. */
export function followPicking(view: ViewCommands): void {
  view.onTap = (triangle) => {
    const g = geometry.value;
    const result = g.state === 'ready' && !g.busy ? g.rebuild?.result : undefined;
    if (triangle !== undefined && result) tapFace(result.faces[result.facetOfTriangle[triangle]]);
  };
  let was = false;
  effect(() => {
    const now = picking.value !== undefined;
    if (now === was) return;
    was = now;
    view.element.classList.toggle('picking', now);
    sheet.value = now ? 'none' : 'properties';
  });
}

export function handleKeys(view: ViewCommands | undefined): void {
  window.addEventListener('keydown', (e) => {
    if (feedbackIsOpen()) return;
    if ((e.ctrlKey || e.metaKey) && !e.altKey) {
      const key = e.key.toLowerCase();
      if (key === 'z' || key === 'y') {
        if (isTyping() || document.querySelector('dialog[open]')) return;
        e.preventDefault();
        if (dragged.value) return;
        if (key === 'y' || e.shiftKey) redo();
        else undo();
        return;
      }
      const action = { s: save, o: chooseFile }[key];
      if (!action) return;
      e.preventDefault();
      // Leaving the field applies what was typed, so that a save includes it.
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      action();
      return;
    }
    if (e.altKey || (e.target as Element).closest?.('input, textarea, select, dialog')) return;
    if (activeSketch.value && sketchKey(e.key)) return;
    if (e.key === 'Escape' && picking.value) stopPicking();
    if (e.key === '?') dialog.value = 'help';
    else if (e.key === 'f' || e.key === 'F') view?.fit();
    else if (VIEW_KEYS[e.key]) view?.setView(VIEW_KEYS[e.key]);
  });
}

function Toolbar(props: { view?: ViewCommands }) {
  const { view } = props;
  const g = geometry.value;
  const canExport = g.state === 'ready' && !g.busy && !!g.rebuild?.result;
  return (
    <header class="toolbar">
      <button type="button" onClick={startNew}>
        {S.fileNew}
      </button>
      <button type="button" onClick={chooseFile}>
        {S.fileOpen}
      </button>
      <button type="button" onClick={save}>
        {S.fileSave}
      </button>
      <button type="button" disabled={!canUndo.value} onClick={undo}>
        {S.undo}
      </button>
      <button type="button" disabled={!canRedo.value} onClick={redo}>
        {S.redo}
      </button>
      <button type="button" disabled={!canExport} onClick={() => void exportStl()}>
        {S.exportStl}
      </button>
      <input
        class="name"
        data-html2canvas-ignore
        aria-label={S.documentName}
        value={doc.value.name ?? ''}
        onChange={(e) => renameDocument(e.currentTarget.value)}
      />
      {changed.value && <span class="changed" title="Not saved" aria-label="Not saved" role="img" />}
      <span class="space" />
      {view && (
        <>
          <button type="button" onClick={() => view.fit()}>
            {S.fit}
          </button>
          <select
            aria-label={S.view}
            disabled={!!activeSketch.value}
            value=""
            onChange={(e) => {
              view.setView(e.currentTarget.value as ViewName);
              e.currentTarget.value = '';
            }}
          >
            <option value="" disabled>
              {S.view}
            </option>
            {Object.entries(S.views).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <button
            type="button"
            aria-pressed={perspective.value}
            disabled={!!activeSketch.value}
            onClick={() => {
              perspective.value = !perspective.value;
              view.setPerspective(perspective.value);
            }}
          >
            {S.perspective}
          </button>
        </>
      )}
      <button
        type="button"
        onClick={() => {
          dialog.value = 'help';
        }}
      >
        {S.help}
      </button>
      <button type="button" onClick={openFeedback}>
        {S.feedback}
      </button>
      <button
        type="button"
        onClick={() => {
          dialog.value = 'about';
        }}
      >
        {S.about}
      </button>
    </header>
  );
}

function StatusBar(props: { view?: ViewCommands }) {
  const g = geometry.value;
  let content: ComponentChildren;
  if (g.state === 'loading') content = S.loading;
  else if (g.state === 'failed') content = <span class="error">{g.message}</span>;
  else if (!g.rebuild?.result) content = g.busy ? S.rebuilding : S.noResult;
  else {
    const { volume, bbox, triangles } = g.rebuild.result;
    const size = bbox[1].map((c, k) => short(c - bbox[0][k])).join(' × ');
    content = (
      <>
        <span>
          {S.volume} <b data-testid="volume">{short(volume, 10)}</b> mm³
        </span>
        <span>
          {S.bounds} <b data-testid="size">{size}</b> mm
        </span>
        <span>
          {S.triangles} <b>{triangles}</b>
        </span>
        {props.view && (
          <span>
            {S.grid} <b>{short(picture.value ? stepOf(picture.value) : props.view.gridStep)}</b> mm
          </span>
        )}
        <span class="space" />
        <span>
          {g.busy ? S.rebuilding : `${S.kernel}. ${S.rebuilt} ${g.rebuild.milliseconds.toFixed(1)} ms`}
        </span>
      </>
    );
  }
  const busy = g.state === 'loading' || (g.state === 'ready' && g.busy);
  return (
    <footer class="status" data-testid="status" data-busy={busy}>
      {content}
    </footer>
  );
}

/** Problems with the model, and messages about files, over the view. */
function Messages() {
  const g = geometry.value;
  const problems = g.state === 'ready' && !g.busy ? (g.rebuild?.diagnostics ?? []) : [];
  const n = notice.value;
  return (
    <div class="messages">
      <RefusalMessage />
      {n && (
        <div class="message" role="alert" data-testid="notice">
          <button
            type="button"
            class="small"
            aria-label={S.close}
            onClick={() => {
              notice.value = undefined;
            }}
          >
            ×
          </button>
          <strong>
            {n.file && <span data-html2canvas-ignore>"{n.file}" </span>}
            {n.title}
          </strong>
          <ul>
            {n.lines.map((line) => (
              <li key={line}>
                <Quoted text={line} />
              </li>
            ))}
          </ul>
        </div>
      )}
      {problems.length > 0 && (
        <div class="message" role="alert" data-testid="problems">
          {problems.map((d) => {
            const plain = rimFault(d);
            const type = findFeature(doc.value, d.featureId ?? '')?.type;
            return (
              <p key={d.message}>
                {plain && type ? `${S.types[type]}: ${plain}` : <Quoted text={d.message} />}
              </p>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Dialog() {
  const ref = useRef<HTMLDialogElement>(null);
  const which = dialog.value;
  useEffect(() => {
    if (which === 'none') ref.current?.close();
    else if (!ref.current?.open) ref.current?.showModal();
  }, [which]);
  return (
    <dialog
      ref={ref}
      aria-label={which === 'help' ? S.help : S.about}
      onClose={() => {
        dialog.value = 'none';
      }}
    >
      {which === 'help' && (
        <>
          <h2>{S.help}</h2>
          <table>
            <tbody>
              {S.helpRows.map(([what, how]) => (
                <tr key={what}>
                  <th scope="row">{what}</th>
                  <td>{how}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      {which === 'about' && (
        <>
          <h2>pocketcad</h2>
          <p>{S.aboutText}</p>
          <p>{S.aboutLicence}</p>
          <p>
            <a href="licenses/index.html" target="_blank" rel="noreferrer">
              {S.aboutThirdParty}
            </a>
          </p>
        </>
      )}
      <form method="dialog">
        <button type="submit">{S.close}</button>
      </form>
    </dialog>
  );
}

function ViewHost(props: { view?: ViewCommands }) {
  const ref = useRef<HTMLDivElement>(null);
  const { view } = props;
  useEffect(() => {
    if (view) ref.current?.append(view.element);
  }, [view]);
  return (
    <div class="view" ref={ref}>
      {!view && <p class="no-view">{S.noWebgl}</p>}
    </div>
  );
}

function SheetTab(props: { name: 'features' | 'properties' }) {
  const { name } = props;
  return (
    <button
      type="button"
      aria-pressed={sheet.value === name}
      onClick={() => {
        sheet.value = sheet.value === name ? 'none' : name;
      }}
    >
      {S[name]}
    </button>
  );
}

export function App(props: { view?: ViewCommands }) {
  return (
    <div class="app" data-sheet={sheet.value}>
      <Toolbar view={props.view} />
      <section class="panel left" aria-label={S.features}>
        <h2>{S.features}</h2>
        <FeatureList />
      </section>
      <main>
        <ViewHost view={props.view} />
        <Drawing />
        <div class="over">
          <ToolBar finish={finishSketch} />
          <Messages />
        </div>
        <ChoiceBar />
        {!activeSketch.value && <PickBar />}
      </main>
      <section class="panel right" aria-label={S.properties}>
        <h2>{S.properties}</h2>
        {activeSketch.value ? <SketchPanel /> : <PropertyPanel />}
      </section>
      <nav class="tabs">
        <SheetTab name="features" />
        <SheetTab name="properties" />
      </nav>
      <StatusBar view={props.view} />
      <Dialog />
    </div>
  );
}
