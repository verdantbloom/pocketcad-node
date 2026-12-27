import {
  activeSketch,
  analysis,
  deleteItems,
  flip,
  readOnly,
  select,
  selection,
  setDriving,
  setEntity,
  setValue,
} from '../../app/sketch.ts';
import type { SketchConstraint, SketchFeature } from '../../core/doc/types.ts';
import { formOf, isKnown } from '../../core/sketch/forms.ts';
import { ProfileError, profile } from '../../core/sketch/profile.ts';
import { NumberField } from '../fields.tsx';
import { S } from '../strings.ts';
import { describe, describeAll, explainShort, nameOf, withNames } from './words.ts';

function whyNoProfile(s: SketchFeature): string | undefined {
  try {
    profile(s);
    return undefined;
  } catch (e) {
    if (e instanceof ProfileError) return withNames(s, e.message);
    throw e;
  }
}

function State(props: { s: SketchFeature }) {
  const { s } = props;
  const a = analysis.value;
  if (!a) return <p class="error">{S.unknownInSketchLong}</p>;
  const list = (ids: string[]) => (
    <ul>
      {describeAll(s, ids).map((line, i) => (
        <li key={i}>{line}</li>
      ))}
    </ul>
  );
  const open = whyNoProfile(s);
  return (
    <>
      <p>{S.freedom(a.dof)}</p>
      {a.unmet.length > 0 && (
        <div class="error" data-testid="unmet">
          {S.unmet}
          {list(a.unmet)}
        </div>
      )}
      {a.redundant.length > 0 && (
        <div data-testid="redundant">
          {S.redundant}
          {list(a.redundant)}
        </div>
      )}
      <p class="hint" data-testid="profile">
        {open ? `${S.noProfile} ${open}.` : S.profileReady}
      </p>
    </>
  );
}

function EntityFields(props: { s: SketchFeature; id: string }) {
  const { s, id } = props;
  const e = s.entities.find((e) => e.id === id);
  if (!e) return null;
  const field = (name: string, label: string, value: number, unit?: string) => (
    <NumberField
      key={`${id} ${name}`}
      label={label}
      unit={unit}
      value={value}
      commit={(v) => explainShort(setEntity(id, name, v))}
    />
  );
  return (
    <>
      <h3>{nameOf(s, id)}</h3>
      {e.type === 'point' && [field('x', 'X', e.x, S.mm), field('y', 'Y', e.y, S.mm)]}
      {e.type === 'circle' && field('r', S.radius, e.r, S.mm)}
      {(e.type === 'circle' || e.type === 'arc') && field('segments', S.segments, e.segments)}
      {e.type === 'arc' && (
        <button type="button" onClick={() => flip(id)}>
          {S.flipArc}
        </button>
      )}
    </>
  );
}

function ConstraintRow(props: { s: SketchFeature; k: SketchConstraint }) {
  const { s, k } = props;
  const known = isKnown(k.type);
  const driving = k.driving !== false;
  const text = describe(s, k);
  const chosen = selection.value.includes(k.id);
  return (
    <li>
      <div class="row">
        <button type="button" class="constraint" aria-pressed={chosen} onClick={() => select([k.id])}>
          {text}
        </button>
        <button
          type="button"
          class="small"
          aria-label={`${S.delete}: ${text}`}
          title={S.delete}
          disabled={readOnly.value && known}
          onClick={() => deleteItems([k.id])}
        >
          ×
        </button>
      </div>
      {chosen && isKnown(k.type) && !readOnly.value && (
        <div class="details">
          {formOf(k.type).value && driving && (
            <NumberField
              label={S.value}
              unit={k.type === 'angle' ? S.degrees : S.mm}
              value={k.value!}
              commit={(v) => explainShort(setValue(k.id, v))}
            />
          )}
          <label class="check">
            <input
              type="checkbox"
              checked={!driving}
              onChange={(e) => {
                const box = e.currentTarget;
                setDriving(k, !box.checked);
                // When that was refused, the box goes back to what the sketch says.
                const now = activeSketch.value?.constraints?.find((c) => c.id === k.id);
                box.checked = now?.driving === false;
              }}
            />
            {S.referenceOnly}
          </label>
        </div>
      )}
    </li>
  );
}

/** The right panel while a sketch is open. */
export function SketchPanel() {
  const s = activeSketch.value;
  if (!s) return null;
  const constraints = s.constraints ?? [];
  const [only, ...more] = selection.value;
  return (
    <div class="sketch-panel" data-testid="sketch-panel">
      <State s={s} />
      {only && more.length === 0 && !readOnly.value && <EntityFields s={s} id={only} />}
      <h3>{S.constraintList}</h3>
      {constraints.length === 0 && <p class="hint">{S.noConstraints}</p>}
      <ul class="constraints" data-testid="constraints">
        {constraints.map((k) => (
          <ConstraintRow key={k.id} s={s} k={k} />
        ))}
      </ul>
    </div>
  );
}
