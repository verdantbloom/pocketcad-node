import { geometry } from '../app/geometry.ts';
import { addFeature, deleteLastFeature, doc, selectedId } from '../app/store.ts';
import type { SimpleType } from '../core/doc/edit.ts';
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

export function FeatureList() {
  const g = geometry.value;
  const rebuild = g.state === 'ready' ? g.rebuild : undefined;
  const broken = new Set([
    ...(rebuild?.diagnostics.map((d) => d.featureId) ?? []),
    ...(rebuild?.blocked ?? []),
  ]);
  const { features, root } = doc.value;
  return (
    <>
      <ol class="features" data-testid="features">
        {features.map((f) => (
          <li key={f.id}>
            <button
              type="button"
              aria-pressed={selectedId.value === f.id}
              onClick={() => {
                selectedId.value = f.id;
              }}
            >
              <span class="id">{f.id}</span>
              {broken.has(f.id) && <span class="mark">⚠</span>}
              {root === f.id && (
                <span class="badge" title={S.resultHint}>
                  {S.result}
                </span>
              )}
              <span class="type">{S.types[f.type]}</span>
            </button>
          </li>
        ))}
      </ol>
      <button type="button" class="wide" disabled={features.length < 2} onClick={deleteLastFeature}>
        {S.deleteLast}
      </button>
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
