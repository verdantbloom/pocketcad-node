import { useState } from 'preact/hooks';
import { editSketch } from '../app/sketch.ts';
import { addPad } from '../app/store.ts';
import type { PadUse } from '../core/doc/edit.ts';
import type { SketchFeature } from '../core/doc/types.ts';
import { NumberField, SelectField } from './fields.tsx';
import { Quoted } from './Quoted.tsx';
import { S } from './strings.ts';

/** Starting sizes. A pocket begins a little above its sketch, so that it does not end exactly on the face. */
const SIZES: Record<PadUse, { h: number; h2: number }> = {
  new: { h: 10, h2: 0 },
  union: { h: 10, h2: 0 },
  subtract: { h: 1, h2: 10 },
};

/** What can be made of a sketch that is not open. */
export function PadForm(props: { sketch: SketchFeature }) {
  const { sketch } = props;
  const [use, setUse] = useState<PadUse>('new');
  const [size, setSize] = useState(SIZES.new);
  const [problems, setProblems] = useState<string[]>([]);
  const cut = use === 'subtract';
  const field = (name: 'h' | 'h2', label: string) => (
    <NumberField
      key={name}
      label={label}
      unit={S.mm}
      value={size[name]}
      commit={(v) => {
        setSize((now) => ({ ...now, [name]: v }));
        return [];
      }}
    />
  );
  const [up, down] = [field('h', cut ? S.pocketUp : S.padUp), field('h2', cut ? S.pocketDown : S.padDown)];
  return (
    <>
      <button type="button" class="wide primary" onClick={() => editSketch(sketch.id)}>
        {S.editSketch}
      </button>
      <h3>{S.useSketch}</h3>
      <SelectField
        label={S.padUse}
        value={use}
        options={(Object.keys(S.padUses) as PadUse[]).map((name) => ({
          value: name,
          label: S.padUses[name],
        }))}
        onSelect={(next) => {
          setUse(next as PadUse);
          setSize(SIZES[next as PadUse]);
          setProblems([]);
        }}
      />
      {cut ? [down, up] : [up, down]}
      {problems.map((text) => (
        <p key={text} class="error" role="alert">
          <Quoted text={text} />
        </p>
      ))}
      <button
        type="button"
        class="wide"
        onClick={() => setProblems(addPad(sketch.id, size, use).map((d) => d.message))}
      >
        {cut ? S.makePocket : S.makePad}
      </button>
    </>
  );
}
