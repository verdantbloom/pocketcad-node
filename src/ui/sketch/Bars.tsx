import { useState } from 'preact/hooks';
import {
  activeSketch,
  analysis,
  cancelCorner,
  choices,
  chooseTool,
  constrain,
  corner,
  cornerForm,
  deleteSelection,
  drawConstruction,
  finishCorner,
  readOnly,
  refusal,
  selection,
  snapToGrid,
  spots,
  startCorner,
  switchConstruction,
  type Tool,
  tool,
} from '../../app/sketch.ts';
import { ARC_SEGMENTS } from '../../core/sketch/edit.ts';
import { CONSTRAINT_TYPES } from '../../core/sketch/forms.ts';
import { NumberField } from '../fields.tsx';
import { Quoted } from '../Quoted.tsx';
import { S } from '../strings.ts';
import { explain, nameOf } from './words.ts';

/** Drawing tools, over the top of the view. */
export function ToolBar(props: { finish: () => void }) {
  const s = activeSketch.value;
  if (!s) return null;
  const a = analysis.value;
  const curves = s.entities.filter((e) => e.type !== 'point' && selection.value.includes(e.id));
  const construction = curves.length > 0 ? curves.every((e) => e.construction) : drawConstruction.value;
  return (
    <div class="sketch-top">
      <div class="bar" role="toolbar" aria-label={S.sketchTools}>
        {(Object.keys(S.tools) as Tool[]).map((name) => (
          <button
            type="button"
            key={name}
            aria-pressed={tool.value === name}
            disabled={readOnly.value && name !== 'select'}
            onClick={() => chooseTool(name)}
          >
            {S.tools[name]}
          </button>
        ))}
        <span class="gap" />
        <button
          type="button"
          aria-pressed={construction}
          title={S.constructionHint}
          disabled={readOnly.value}
          onClick={switchConstruction}
        >
          {S.construction}
        </button>
        <button
          type="button"
          aria-pressed={snapToGrid.value}
          title={S.snapHint}
          onClick={() => {
            snapToGrid.value = !snapToGrid.value;
          }}
        >
          {S.snap}
        </button>
        <button type="button" class="primary" onClick={props.finish}>
          {S.finishSketch}
        </button>
      </div>
      <p class="freedom" data-testid="freedom" data-dof={a?.dof} role="status">
        {a ? S.freedom(a.dof) : S.unknownInSketch}
        {a && a.redundant.length > 0 && ` ${S.someRedundant}`}
        {a && !a.solved && ` ${S.someUnmet}`}
      </p>
    </div>
  );
}

/** Asks for the size of a rounded or bevelled corner. */
function CornerForm(props: { form: NonNullable<typeof cornerForm.value> }) {
  const { type, lines, size } = props.form;
  const round = type === 'fillet';
  const [sizes, setSizes] = useState([size, round ? ARC_SEGMENTS : size]);
  const s = activeSketch.value;
  if (!s) return null;
  const field = (i: number, label: string, unit?: string) => (
    <NumberField
      label={label}
      unit={unit}
      value={sizes[i]}
      commit={(v) => {
        setSizes((now) => now.with(i, v));
        return [];
      }}
    />
  );
  const along = (i: number) => field(i, S.alongLine(nameOf(s, lines[i])), S.mm);
  const [a, b] = sizes;
  const name = round ? S.roundCorner : S.bevelCorner;
  return (
    <section class="bar choices corner" aria-label={name}>
      {round ? field(0, S.radius, S.mm) : along(0)}
      {round ? field(1, S.segments) : along(1)}
      <button
        type="button"
        class="primary"
        onClick={() =>
          finishCorner(round ? { type, lines, r: a, segments: b } : { type, lines, d: a, d2: b })
        }
      >
        {name}
      </button>
      <button type="button" onClick={cancelCorner}>
        {S.cancel}
      </button>
    </section>
  );
}

/** What can be done with the selection, or what to do next, over the bottom of the view. */
export function ChoiceBar() {
  if (!activeSketch.value) return null;
  if (tool.value !== 'select')
    return <p class="hint-bar">{S.toolHints[tool.value][Math.min(spots.value.length, 2)]}</p>;
  if (selection.value.length === 0) return <p class="hint-bar">{S.selectHint}</p>;
  const form = cornerForm.value;
  if (form) return <CornerForm key={`${form.type} ${form.lines}`} form={form} />;
  const possible = choices(CONSTRAINT_TYPES);
  return (
    <div class="bar choices" role="toolbar" aria-label={S.addConstraint}>
      {possible.map(({ type, refs }) => (
        <button type="button" key={type} onClick={() => constrain(type, refs)}>
          {S.constraints[type]}
        </button>
      ))}
      {possible.length === 0 && !corner.value && <span class="hint">{S.noConstraintFits}</span>}
      {corner.value && (
        <>
          <span class="gap" />
          <button type="button" onClick={() => startCorner('fillet')}>
            {S.roundCorner}
          </button>
          <button type="button" onClick={() => startCorner('chamfer')}>
            {S.bevelCorner}
          </button>
        </>
      )}
      <span class="gap" />
      <button type="button" onClick={deleteSelection}>
        {S.delete}
      </button>
    </div>
  );
}

/** Why the last edit was not made. */
export function RefusalMessage() {
  const r = refusal.value;
  if (!r) return null;
  const { title, lines } = explain(r);
  return (
    <div class="message" role="alert" data-testid="refusal">
      <button
        type="button"
        class="small"
        aria-label={S.close}
        onClick={() => {
          refusal.value = undefined;
        }}
      >
        ×
      </button>
      <strong>{title}</strong>
      {lines.length > 0 && (
        <ul>
          {lines.map((line) => (
            <li key={line}>
              <Quoted text={line} />
            </li>
          ))}
        </ul>
      )}
      {r.why === 'conflicting' && r.asReference && (
        <p>
          <button type="button" onClick={r.asReference}>
            {S.keepAsReference}
          </button>
        </p>
      )}
    </div>
  );
}
