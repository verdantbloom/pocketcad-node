import { signal } from '@preact/signals';
import { geometry } from '../app/geometry.ts';
import { editSketch, startSketch } from '../app/sketch.ts';
import { addFeature, deleteLastFeature, doc, selectedId } from '../app/store.ts';
import { type SimpleType, withoutFeature } from '../core/doc/edit.ts';
import { partsOf } from '../core/doc/rims.ts';
import type { Feature, PlaneName } from '../core/doc/types.ts';
import { NumberField } from './fields.tsx';
import { S } from './strings.ts';

const SIMPLE: SimpleType[] = [
  'box',
  'cylinder',
  'sphere',
  'extrude',
  'transform',
  'union',
  'subtract',
  'intersect',
];

/** Offset of the next new sketch. */
const offset = signal(0);

function NewSketch() {
  return (
    <>
      <h3>{S.newSketch}</h3>
      <div class="planes">
        {(Object.keys(S.planes) as PlaneName[]).map((plane) => (
          <button
            type="button"
            key={plane}
            title={S.planes[plane]}
            aria-label={`${S.newSketch} ${plane}`}
            onClick={() => startSketch(plane, offset.value)}
          >
            {plane}
          </button>
        ))}
      </div>
      <NumberField
        label={S.offset}
        unit={S.mm}
        value={offset.value}
        commit={(v) => {
          offset.value = v;
          return [];
        }}
      />
    </>
  );
}

/** What a step is called. A pad with its rounds and bevels and the boolean that uses it are one step with a name of its own. */
export function typeName(f: Feature): string {
  if (!partsOf(doc.value, f)) return S.types[f.type];
  return f.type === 'subtract' ? S.pocket : S.padJoined;
}

export function FeatureList() {
  const g = geometry.value;
  const rebuild = g.state === 'ready' ? g.rebuild : undefined;
  const broken = new Set([
    ...(rebuild?.diagnostics.map((d) => d.featureId) ?? []),
    ...(rebuild?.blocked ?? []),
  ]);
  const { features, root } = doc.value;
  const steps = features.map((f) => {
    const parts = partsOf(doc.value, f);
    return { f, inner: parts ? [parts.pad.id, ...parts.rims.map((r) => r.id)] : [] };
  });
  const inside = new Set(steps.flatMap((s) => s.inner));
  return (
    <>
      <ol class="features" data-testid="features">
        {steps
          .filter(({ f }) => !inside.has(f.id))
          .map(({ f, inner }) => (
            <li key={f.id}>
              <button
                type="button"
                aria-pressed={selectedId.value === f.id}
                onClick={() => {
                  selectedId.value = f.id;
                }}
                onDblClick={() => f.type === 'sketch' && editSketch(f.id)}
              >
                <span class="id" data-html2canvas-ignore>
                  {f.id}
                </span>
                {[f.id, ...inner].some((id) => broken.has(id)) && <span class="mark">⚠</span>}
                {root === f.id && (
                  <span class="badge" title={S.resultHint}>
                    {S.result}
                  </span>
                )}
                <span class="type">{typeName(f)}</span>
              </button>
            </li>
          ))}
      </ol>
      <button
        type="button"
        class="wide"
        disabled={!withoutFeature(doc.value, features[features.length - 1].id)}
        onClick={deleteLastFeature}
      >
        {S.deleteLast}
      </button>
      <NewSketch />
      <h3>{S.addStep}</h3>
      <div class="palette">
        {SIMPLE.map((type) => (
          <button type="button" key={type} onClick={() => addFeature(type)}>
            {S.types[type]}
          </button>
        ))}
      </div>
    </>
  );
}
