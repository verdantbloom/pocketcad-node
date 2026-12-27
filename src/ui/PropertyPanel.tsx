import { doc, editFeature, selectedId, setRoot } from '../app/store.ts';
import { findFeature } from '../core/doc/edit.ts';
import type { BooleanFeature, Feature, Vec2, Vec3 } from '../core/doc/types.ts';
import { Group, NumberField, parseNumber, SelectField, TextField } from './fields.tsx';
import { S } from './strings.ts';

function edit(f: Feature, fields: Record<string, unknown>): string[] {
  return editFeature(f.id, fields).map((d) => d.message);
}

/** Ids of the features before `f`: the only ones it may be built from. */
function earlier(f: Feature): string[] {
  const { features } = doc.value;
  return features.slice(0, features.indexOf(f)).map((e) => e.id);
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
          value=""
          options={[{ value: '', label: S.addInput }, ...free.map(asOption)]}
          onSelect={(id) => edit(f, { inputs: [...f.inputs, id] })}
        />
      )}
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
            value={f.input}
            options={earlier(f).map(asOption)}
            onSelect={(input) => edit(f, { input })}
          />
          <Vector f={f} field="translate" label={S.translate} unit={S.mm} value={f.translate} />
          <Vector f={f} field="rotate" label={S.rotate} unit={S.degrees} value={f.rotate} />
        </>
      );
    case 'sketch':
    case 'pad':
      return null;
    default:
      return <Inputs f={f} />;
  }
}

export function PropertyPanel() {
  const f = findFeature(doc.value, selectedId.value);
  if (!f) return null;
  return (
    // The key gives each feature fresh fields, so half-typed text never moves to another one.
    <div key={f.id} class="properties" data-testid="properties">
      <h3>
        {f.id} <small>{S.types[f.type]}</small>
      </h3>
      <Fields f={f} />
      {doc.value.root === f.id ? (
        <p class="hint">{S.isRoot}</p>
      ) : (
        <button type="button" onClick={() => setRoot(f.id)}>
          {S.setRoot}
        </button>
      )}
    </div>
  );
}
