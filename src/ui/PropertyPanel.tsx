import { editSketch } from '../app/sketch.ts';
import { deleteFeature, doc, editFeature, selectedId, setRoot } from '../app/store.ts';
import { findFeature, withoutFeature } from '../core/doc/edit.ts';
import { partsOf } from '../core/doc/rims.ts';
import {
  type BooleanFeature,
  type Feature,
  isSolid,
  type PadFeature,
  type Vec2,
  type Vec3,
} from '../core/doc/types.ts';
import { typeName } from './FeatureList.tsx';
import { Group, NumberField, parseNumber, SelectField, TextField } from './fields.tsx';
import { PadForm } from './PadForm.tsx';
import { RimFields, RimSection } from './Rims.tsx';
import { S } from './strings.ts';

function edit(f: Feature, fields: Record<string, unknown>): string[] {
  return editFeature(f.id, fields).map((d) => d.message);
}

/** Ids of the solids, or of the sketches, before `f`: the only ones it may be built from. */
function earlier(f: Feature, solids = true): string[] {
  const { features } = doc.value;
  const before = features.slice(0, features.indexOf(f));
  return before.filter((e) => isSolid(e) === solids).map((e) => e.id);
}

const asOption = (id: string) => ({ value: id, label: id });

function Num(props: { f: Feature; field: string; label: string; unit?: string }) {
  const { f, field, label, unit } = props;
  const value = (f as unknown as Record<string, number>)[field];
  return <NumberField label={label} unit={unit} value={value} commit={(v) => edit(f, { [field]: v })} />;
}

function Vector(props: { f: Feature; field: string; label: string; unit: string; value: Vec3 }) {
  const { f, field, label, unit, value } = props;
  return (
    <Group label={label}>
      {(['X', 'Y', 'Z'] as const).map((axis, i) => (
        <NumberField
          key={axis}
          label={axis}
          unit={unit}
          value={value[i]}
          commit={(v) => edit(f, { [field]: value.with(i, v) })}
        />
      ))}
    </Group>
  );
}

function Points(props: { f: Feature; points: Vec2[] }) {
  const commit = (text: string): string[] => {
    const points: Vec2[] = [];
    for (const [i, line] of text.split('\n').entries()) {
      if (line.trim() === '') continue;
      const numbers = line
        .trim()
        .split(/\s*[,;]\s*|\s+/)
        .map(parseNumber);
      if (numbers.length !== 2 || numbers.includes(undefined)) return [S.badPoint(i + 1)];
      points.push(numbers as Vec2);
    }
    return edit(props.f, { points });
  };
  return (
    <TextField
      label={S.points}
      multiline
      value={props.points.map((p) => p.join(', ')).join('\n')}
      commit={commit}
    />
  );
}

function Inputs(props: { f: BooleanFeature }) {
  const { f } = props;
  const free = earlier(f).filter((id) => !f.inputs.includes(id));
  const label = (i: number) => {
    if (f.type !== 'subtract') return `${S.input} ${i + 1}`;
    return i === 0 ? S.inputBase : `${S.inputTool} ${i}`;
  };
  return (
    <>
      {f.inputs.map((id, i) => (
        <div class="row" key={id}>
          <SelectField
            label={label(i)}
            names
            value={id}
            options={[id, ...free].map(asOption)}
            onSelect={(next) => edit(f, { inputs: f.inputs.with(i, next) })}
          />
          <button
            type="button"
            class="small"
            aria-label={`${S.removeInput} ${id}`}
            title={S.removeInput}
            disabled={f.inputs.length === 1}
            onClick={() => edit(f, { inputs: f.inputs.toSpliced(i, 1) })}
          >
            ×
          </button>
        </div>
      ))}
      {free.length > 0 && (
        <SelectField
          key={f.inputs.length}
          label={S.addInput}
          hideLabel
          names
          value=""
          options={[{ value: '', label: S.addInput }, ...free.map(asOption)]}
          onSelect={(id) => edit(f, { inputs: [...f.inputs, id] })}
        />
      )}
    </>
  );
}

function PadFields(props: { f: PadFeature; cut?: boolean }) {
  const { f, cut } = props;
  const up = <Num key="h" f={f} field="h" label={cut ? S.pocketUp : S.padUp} unit={S.mm} />;
  const value = f.h2 ?? 0;
  const down = (
    <NumberField
      key="h2"
      label={cut ? S.pocketDown : S.padDown}
      unit={S.mm}
      value={value}
      commit={(h2) => edit(f, { h2 })}
    />
  );
  return (
    <>
      <SelectField
        label={S.sketchInput}
        names
        value={f.sketch}
        options={earlier(f, false).map(asOption)}
        onSelect={(sketch) => edit(f, { sketch })}
      />
      {cut ? [down, up] : [up, down]}
      <button type="button" class="wide" onClick={() => editSketch(f.sketch)}>
        {S.editSketch}
      </button>
    </>
  );
}

function Fields(props: { f: Feature }) {
  const { f } = props;
  switch (f.type) {
    case 'box':
      return (['x', 'y', 'z'] as const).map((k) => (
        <Num key={k} f={f} field={k} label={S.size[k]} unit={S.mm} />
      ));
    case 'cylinder':
      return (
        <>
          <Num f={f} field="r" label={S.radius} unit={S.mm} />
          <Num f={f} field="h" label={S.height} unit={S.mm} />
          <Num f={f} field="segments" label={S.segments} />
        </>
      );
    case 'sphere':
      return (
        <>
          <Num f={f} field="r" label={S.radius} unit={S.mm} />
          <Num f={f} field="segments" label={S.segments} />
        </>
      );
    case 'extrude':
      return (
        <>
          <Points f={f} points={f.points} />
          <Num f={f} field="h" label={S.height} unit={S.mm} />
        </>
      );
    case 'transform':
      return (
        <>
          <SelectField
            label={S.input}
            names
            value={f.input}
            options={earlier(f).map(asOption)}
            onSelect={(input) => edit(f, { input })}
          />
          <Vector f={f} field="translate" label={S.translate} unit={S.mm} value={f.translate} />
          <Vector f={f} field="rotate" label={S.rotate} unit={S.degrees} value={f.rotate} />
        </>
      );
    case 'pad':
      return <PadFields f={f} />;
    case 'sketch':
      return (
        <>
          <SelectField
            label={S.plane}
            value={f.plane}
            options={Object.entries(S.planes).map(([value, label]) => ({ value, label }))}
            onSelect={(plane) => edit(f, { plane })}
          />
          <NumberField
            label={S.offset}
            unit={S.mm}
            value={f.offset ?? 0}
            commit={(offset) => edit(f, { offset })}
          />
          <PadForm sketch={f} />
        </>
      );
    case 'round':
    case 'bevel':
      return <RimFields rim={f} />;
    default: {
      const parts = partsOf(doc.value, f);
      if (!parts) return <Inputs f={f} />;
      const { pad, rims } = parts;
      return (
        <>
          <PadFields f={pad} cut={f.type === 'subtract'} />
          <SelectField
            label={S.inputBase}
            names
            value={f.inputs[0]}
            options={earlier(pad).map(asOption)}
            onSelect={(base) => edit(f, { inputs: [base, rims.at(-1)?.id ?? pad.id] })}
          />
        </>
      );
    }
  }
}

export function PropertyPanel() {
  const f = findFeature(doc.value, selectedId.value);
  if (!f) return null;
  const deletable = withoutFeature(doc.value, f.id) !== undefined;
  return (
    // The key gives each feature fresh fields, so half-typed text never moves to another one.
    <div key={f.id} class="properties" data-testid="properties">
      <h3>
        <span data-html2canvas-ignore>{f.id} </span>
        <small>{typeName(f)}</small>
      </h3>
      <Fields f={f} />
      <RimSection f={f} />
      {doc.value.root === f.id ? (
        <p class="hint">{S.isRoot}</p>
      ) : (
        isSolid(f) && (
          <button type="button" onClick={() => setRoot(f.id)}>
            {S.setRoot}
          </button>
        )
      )}
      <button
        type="button"
        class="wide apart"
        disabled={!deletable}
        title={deletable ? undefined : S.deleteStepBlocked}
        onClick={() => deleteFeature(f.id)}
      >
        {S.deleteStep}
      </button>
    </div>
  );
}
