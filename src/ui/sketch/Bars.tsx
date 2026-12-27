import {
  activeSketch,
  analysis,
  choices,
  chooseTool,
  constrain,
  deleteSelection,
  drawConstruction,
  readOnly,
  refusal,
  selection,
  snapToGrid,
  spots,
  switchConstruction,
  type Tool,
  tool,
} from '../../app/sketch.ts';
import { CONSTRAINT_TYPES } from '../../core/sketch/forms.ts';
import { Quoted } from '../Quoted.tsx';
import { S } from '../strings.ts';
import { explain } from './words.ts';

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

/** What can be done with the selection, or what to do next, over the bottom of the view. */
export function ChoiceBar() {
  if (!activeSketch.value) return null;
  if (tool.value !== 'select')
    return <p class="hint-bar">{S.toolHints[tool.value][Math.min(spots.value.length, 2)]}</p>;
  if (selection.value.length === 0) return <p class="hint-bar">{S.selectHint}</p>;
  const possible = choices(CONSTRAINT_TYPES);
  return (
    <div class="bar choices" role="toolbar" aria-label={S.addConstraint}>
      {possible.map(({ type, refs }) => (
        <button type="button" key={type} onClick={() => constrain(type, refs)}>
          {S.constraints[type]}
        </button>
      ))}
      {possible.length === 0 && <span class="hint">{S.noConstraintFits}</span>}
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
