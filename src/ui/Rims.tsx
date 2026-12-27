import type { ComponentChildren } from 'preact';
import { geometry } from '../app/geometry.ts';
import {
  addRim,
  choiceProblem,
  clash,
  type EdgeMode,
  loopsOf,
  modeOf,
  picking,
  placesOf,
  type Subject,
  setMode,
  startPicking,
  stopPicking,
  subjectOf,
  toggleLoop,
  toggleSide,
} from '../app/rims.ts';
import { deleteFeature, doc, editFeature } from '../app/store.ts';
import { findFeature } from '../core/doc/edit.ts';
import { partsOf } from '../core/doc/rims.ts';
import { type Feature, isRim, type RimFeature, type RimPlace } from '../core/doc/types.ts';
import type { Diagnostic } from '../core/errors.ts';
import { NumberField, SelectField } from './fields.tsx';
import { short } from './format.ts';
import { nameOf } from './sketch/words.ts';
import { S } from './strings.ts';

/** What an edge of an outline is called on the screen. Ids are not shown: feedback pictures are public. */
function edgeName({ prism, sketch }: Subject, edge: string): string {
  switch (prism.type) {
    case 'pad':
      return sketch?.entities.some((e) => e.id === edge) ? nameOf(sketch, edge) : S.lostEdge;
    case 'cylinder':
      return S.outline(1);
    case 'box':
      return S.boxSides[edge as keyof typeof S.boxSides] ?? S.lostEdge;
    case 'extrude': {
      const { points } = prism;
      const k = Number(edge);
      if (!points[k]) return S.lostEdge;
      const ends = [points[k], points[(k + 1) % points.length]];
      const [from, to] = ends.map((p) => p.map((v) => short(v)).join(', '));
      return S.extrudeSide(k + 1, from, to);
    }
  }
}

/** A fault of a round or bevel in plain words, or undefined when the diagnostic is about something else. */
export function rimFault(d: Diagnostic): string | undefined {
  const rim = d.rim && findFeature(doc.value, d.featureId ?? '');
  const subject = rim && subjectOf(doc.value, rim);
  if (!d.rim || !subject) return undefined;
  const { why, sides } = d.rim;
  return S.rimFaults[why](sides.map((s) => edgeName(subject, s)).join(S.and));
}

function Check(props: { on: boolean; toggle: () => void; children: ComponentChildren }) {
  return (
    <label class="check">
      <input
        type="checkbox"
        checked={props.on}
        onChange={(e) => {
          // The document decides. When it refuses, nothing is drawn anew, so the box goes back here.
          e.currentTarget.checked = props.on;
          props.toggle();
        }}
      />
      <span>{props.children}</span>
    </label>
  );
}

function Edges(props: { rim: RimFeature; subject: Subject }) {
  const { rim, subject } = props;
  const loops = loopsOf(subject);
  const mode = modeOf(rim);
  const all = loops.flatMap((l) => l.edges);
  if (all.length <= 1 && mode === 'all') return <p class="hint">{S.wholeOutline}</p>;
  const lost = (rim.sides ?? rim.loops ?? []).filter((name) => !all.includes(name));
  const possible = { all: true, loops: loops.length > 1, sides: all.length > 1 };
  const modes = (['all', 'loops', 'sides'] as const).filter((m) => m === mode || possible[m]);
  const wrong = choiceProblem.value?.rim === rim.id && choiceProblem.value.why;
  const active = picking.value?.id === rim.id;
  const loopName = (l: (typeof loops)[number]) => {
    const n = loops.filter((o) => o.hole === l.hole).indexOf(l) + 1;
    const edges = l.edges.slice(0, 3).map((e) => edgeName(subject, e));
    return `${l.hole ? S.hole(n) : S.outline(n)}: ${edges.join(', ')}${l.edges.length > 3 ? ' …' : ''}`;
  };
  return (
    <>
      <SelectField
        label={S.whichEdges}
        value={mode}
        options={modes.map((m) => ({ value: m, label: S.edgeModes[m] }))}
        onSelect={(m) => setMode(rim, subject, m as EdgeMode)}
      />
      {mode !== 'all' && (
        <fieldset class="checks">
          <legend>{S.edgeModes[mode]}</legend>
          {mode === 'sides' &&
            all.map((edge) => (
              <Check key={edge} on={!!rim.sides?.includes(edge)} toggle={() => toggleSide(rim, edge)}>
                {edgeName(subject, edge)}
              </Check>
            ))}
          {mode === 'loops' &&
            loops.map((l) => (
              <Check
                key={l.edges[0]}
                on={l.edges.some((e) => rim.loops?.includes(e))}
                toggle={() => toggleLoop(rim, l.edges)}
              >
                {loopName(l)}
              </Check>
            ))}
          {lost.map((name) => (
            <Check
              key={name}
              on
              toggle={() => (mode === 'sides' ? toggleSide(rim, name) : toggleLoop(rim, [name]))}
            >
              <span class="error">{S.lostEdge}</span>
            </Check>
          ))}
        </fieldset>
      )}
      {wrong && !active && (
        <p class="error" role="alert">
          {S.choiceProblems[wrong]}
        </p>
      )}
      <button
        type="button"
        class="wide"
        aria-pressed={active}
        onClick={() => (active ? stopPicking() : startPicking(rim.id))}
      >
        {S.pickEdges}
      </button>
    </>
  );
}

export function RimFields(props: { rim: RimFeature }) {
  const { rim } = props;
  const subject = subjectOf(doc.value, rim);
  if (!subject) return null;
  const g = geometry.value;
  const found = g.state === 'ready' && !g.busy ? g.rebuild?.diagnostics : undefined;
  const fault = found?.find((d) => d.featureId === rim.id);
  const commit = (fields: Record<string, unknown>) => editFeature(rim.id, fields).map((d) => d.message);
  const field = (name: string, label: string, value: number, unit?: string) => (
    <NumberField label={label} unit={unit} value={value} commit={(v) => commit({ [name]: v })} />
  );
  // Places that do not go together with another round or bevel of this solid are not offered.
  const others = subject.rims.filter((r) => r !== rim);
  const free = placesOf(subject).filter((p) => p.at === rim.at || !others.some((r) => clash(r.at, p.at)));
  const places: { value: RimPlace; label: string }[] = free.map((p) => ({
    value: p.at,
    label: S.places[p.name],
  }));
  if (!places.some((p) => p.value === rim.at)) places.push({ value: rim.at, label: S.places[rim.at] });
  return (
    <>
      {fault && (
        <p class="error" role="alert" data-testid="rim-fault">
          {rimFault(fault) ?? S.rimBroken}
        </p>
      )}
      <SelectField label={S.where} value={rim.at} options={places} onSelect={(at) => commit({ at })} />
      {rim.type === 'round' ? (
        <>
          {field('r', S.radius, rim.r, S.mm)}
          {field('segments', S.segments, rim.segments)}
        </>
      ) : (
        <>
          {field('d', S.bevelIn, rim.d, S.mm)}
          <NumberField
            label={S.bevelAlong}
            unit={S.mm}
            value={rim.d2 ?? rim.d}
            // The same size is not stored, so that it goes on following the other one.
            commit={(v) => commit({ d2: v === rim.d ? undefined : v })}
          />
        </>
      )}
      <Edges rim={rim} subject={subject} />
    </>
  );
}

/** Rounds and bevels in the panel of a step: what there is, buttons for more, or why there can be none. */
export function RimSection(props: { f: Feature }) {
  const { f } = props;
  if (f.type === 'sketch') return null;
  const subject = subjectOf(doc.value, f);
  if (!subject) return <p class="hint">{f.type === 'sphere' ? S.noRimsSphere : S.noRims}</p>;
  const isPad = subject.prism.type === 'pad';
  return (
    <section class="rims" data-testid="rims">
      <h3>{S.edges}</h3>
      {partsOf(doc.value, f)?.rims.map((rim) => (
        <div key={rim.id} class="rim" data-testid="rim">
          <div class="row">
            <h4>{S.types[rim.type]}</h4>
            <button
              type="button"
              class="small"
              aria-label={`${S.delete}: ${S.types[rim.type]}`}
              title={S.delete}
              onClick={() => deleteFeature(rim.id)}
            >
              ×
            </button>
          </div>
          <RimFields rim={rim} />
        </div>
      ))}
      <div class="palette">
        {(['round', 'bevel'] as const).map((type) => (
          <button type="button" key={type} onClick={() => addRim(f.id, type)}>
            {S.types[type]}
          </button>
        ))}
      </div>
      {!isRim(f) && <p class="hint">{isPad ? S.uprightInSketch : S.uprightNeedsPad}</p>}
    </section>
  );
}

/** Over the bottom of the view while edges are chosen there. */
export function PickBar() {
  const rim = picking.value;
  if (!rim) return null;
  const wrong = choiceProblem.value?.rim === rim.id && choiceProblem.value.why;
  return (
    <div class="bar choices" data-testid="pick-bar">
      <span class={wrong ? 'error' : 'hint'} role="status">
        {wrong ? S.choiceProblems[wrong] : S.pickHint}
      </span>
      <button type="button" class="primary" onClick={stopPicking}>
        {S.pickDone}
      </button>
    </div>
  );
}
