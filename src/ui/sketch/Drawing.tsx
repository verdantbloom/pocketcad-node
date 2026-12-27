import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import {
  activeSketch,
  analysis,
  editedDimension,
  readOnly,
  refusal,
  select,
  selection,
  setValue,
  shownSketch,
  spots,
  tool,
} from '../../app/sketch.ts';
import type { SketchConstraint, SketchFeature, Vec2 } from '../../core/doc/types.ts';
import { arcVertices, circleVertices, pointsOf } from '../../core/sketch/curves.ts';
import { placeOf } from '../../core/sketch/edit.ts';
import { formOf, isKnown } from '../../core/sketch/forms.ts';
import { polylineOf } from '../../core/sketch/pick.ts';
import type { Picture } from '../../view/viewport.ts';
import { parseNumber } from '../fields.tsx';
import { S } from '../strings.ts';
import { picture } from '../view.ts';
import { type DimensionShape, shapeOf } from './dimension.ts';
import { nextSpot, underPointer } from './pointer.ts';
import { fromScreen, stepOf, toScreen } from './screen.ts';
import { describe, explainShort, sizeOf } from './words.ts';

const pathOf = (p: Picture, points: Vec2[]) =>
  points
    .map((q) => toScreen(p, q))
    .map(({ x, y }, i) => `${i ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)}`)
    .join('');

function Grid(props: { p: Picture }) {
  const { p } = props;
  const step = stepOf(p);
  const [x0, y1] = fromScreen(p, { x: 0, y: 0 });
  const [x1, y0] = fromScreen(p, { x: p.width, y: p.height });
  const paths = { minor: '', major: '', x: '', y: '' };
  const kind = (i: number, axis: 'x' | 'y') => (i === 0 ? axis : i % 5 === 0 ? 'major' : 'minor');
  for (let i = Math.ceil(x0 / step); i * step <= x1; i++)
    paths[kind(i, 'y')] += `M${toScreen(p, [i * step, 0]).x.toFixed(1)} 0V${p.height}`;
  for (let i = Math.ceil(y0 / step); i * step <= y1; i++)
    paths[kind(i, 'x')] += `M0 ${toScreen(p, [0, i * step]).y.toFixed(1)}H${p.width}`;
  return (
    <g class="grid">
      {Object.entries(paths).map(([name, d]) => (
        <path key={name} class={name} d={d} />
      ))}
    </g>
  );
}

/** The shape being drawn, up to where the pointer is. */
function Preview(props: { s: SketchFeature; p: Picture }) {
  const { s, p } = props;
  const next = nextSpot.value;
  const known = (id: string) => s.entities.some((e) => e.id === id);
  const all = [...spots.value, ...(next && (!('id' in next) || known(next.id)) ? [next] : [])].map((spot) =>
    placeOf(s, spot),
  );
  const [a, b, c] = all;
  const gap = (q: Vec2) => Math.hypot(q[0] - a[0], q[1] - a[1]);
  let points: Vec2[] = [];
  if (b && tool.value === 'line') points = [a, b];
  else if (b && tool.value === 'rectangle') points = [a, [b[0], a[1]], b, [a[0], b[1]], a];
  else if (b && !c && (tool.value === 'circle' || tool.value === 'arc')) {
    const ring = circleVertices(a, gap(b), 64);
    points = [...ring, ring[0]];
  } else if (c && tool.value === 'arc' && gap(c) > 1e-9) {
    const t = gap(b) / gap(c);
    points = arcVertices(a, b, [a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t], 32);
  }
  return (
    <g class="preview">
      {points.length > 1 && <path d={pathOf(p, points)} />}
      {all.map((q, i) => {
        const { x, y } = toScreen(p, q);
        return <circle key={i} cx={x} cy={y} r={4} />;
      })}
    </g>
  );
}

/** Types a dimension where it stands. Enter or leaving the field applies it, Escape does not. */
function DimensionInput(props: { s: SketchFeature; k: SketchConstraint }) {
  const { s, k } = props;
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  const [errors, setErrors] = useState<string[]>([]);
  useLayoutEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const close = () => {
    done.current = true;
    if (editedDimension.value === k.id) editedDimension.value = undefined;
  };
  const finish = (leaving: boolean) => {
    if (done.current || !ref.current) return;
    const text = ref.current.value.trim();
    const value = parseNumber(text);
    if (value === undefined) {
      if (leaving) close();
      else setErrors([S.notANumber(text)]);
      return;
    }
    const refused = value === k.value ? undefined : setValue(k.id, value);
    if (refused && !leaving) {
      setErrors(explainShort(refused));
      return;
    }
    close();
    refusal.value = refused;
  };
  const signed = isKnown(k.type) && formOf(k.type).value === 'any';
  return (
    <span class="dimension-input">
      <input
        ref={ref}
        aria-label={describe(s, k)}
        aria-invalid={errors.length > 0}
        type="text"
        // The number pads of phones have no minus.
        inputMode={signed ? 'text' : 'decimal'}
        autocomplete="off"
        defaultValue={String(k.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') finish(false);
          if (e.key === 'Escape') close();
        }}
        onBlur={() => finish(true)}
      />
      {errors.length > 0 && (
        <span class="error" role="alert">
          {errors.join(' ')}
        </span>
      )}
    </span>
  );
}

function Dimension(props: { s: SketchFeature; k: SketchConstraint; x: number; y: number }) {
  const { s, k } = props;
  const reference = k.driving === false;
  const size = sizeOf(s, k);
  return (
    <div class="dimension" style={{ left: `${props.x}px`, top: `${props.y}px` }}>
      {editedDimension.value === k.id ? (
        <DimensionInput s={s} k={k} />
      ) : (
        <button
          type="button"
          class={selection.value.includes(k.id) ? 'chosen' : undefined}
          aria-label={`${describe(s, k)}${reference ? `, ${S.reference}` : ''}`}
          onClick={() => {
            if (reference || readOnly.value) select([k.id]);
            else editedDimension.value = k.id;
          }}
        >
          {reference ? `(${size})` : size}
        </button>
      )}
    </div>
  );
}

/** The open sketch, laid over the 3D view. The view below it gets the mouse and the fingers. */
export function Drawing() {
  const s = shownSketch.value;
  const p = picture.value;
  if (!s || !p || !activeSketch.value) return null;
  const at = pointsOf(s.entities);
  const constraints = s.constraints ?? [];
  const chosen = new Set(selection.value);
  const refsOf = (ids: string[]) =>
    new Set(constraints.filter((k) => ids.includes(k.id) && isKnown(k.type)).flatMap((k) => k.refs));
  const linked = refsOf(selection.value);
  const r = refusal.value;
  const wrong = refsOf(r?.why === 'conflicting' ? r.ids : (analysis.value?.unmet ?? []));
  const classOf = (id: string, construction?: boolean) =>
    [
      analysis.value?.dof === 0 && 'settled',
      construction && 'construction',
      wrong.has(id) && 'wrong',
      linked.has(id) && 'linked',
      underPointer.value === id && 'hover',
      chosen.has(id) && 'chosen',
    ]
      .filter(Boolean)
      .join(' ');

  const dimensions: (DimensionShape & { k: SketchConstraint })[] = [];
  for (const k of constraints) {
    // One that would cover another moves farther out.
    const isFree = (d: DimensionShape) =>
      dimensions.every((o) => Math.abs(o.label.x - d.label.x) > 62 || Math.abs(o.label.y - d.label.y) > 24);
    const shapes = [0, 1, 2, 3].map((level) => shapeOf(s, k, p, level)).filter((d) => d !== undefined);
    const shape = shapes.find(isFree) ?? shapes[0];
    if (shape) dimensions.push({ k, ...shape });
  }

  return (
    <div class="drawing" data-tool={tool.value} data-testid="drawing">
      <svg width={p.width} height={p.height} viewBox={`0 0 ${p.width} ${p.height}`} aria-hidden="true">
        <Grid p={p} />
        <g class="dimensions">
          {dimensions.flatMap(({ k, lines }) =>
            lines.map(([a, b], i) => <line key={`${k.id} ${i}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} />),
          )}
        </g>
        <g class="curves">
          {s.entities.map(
            (e) =>
              e.type !== 'point' && (
                <path key={e.id} class={classOf(e.id, e.construction)} d={pathOf(p, polylineOf(e, at))} />
              ),
          )}
        </g>
        <g class="points">
          {s.entities.map((e) => {
            if (e.type !== 'point') return null;
            const { x, y } = toScreen(p, [e.x, e.y]);
            return <circle key={e.id} class={classOf(e.id)} cx={x} cy={y} r={4} />;
          })}
        </g>
        <Preview s={s} p={p} />
      </svg>
      {dimensions.map(({ k, label }) => (
        <Dimension key={k.id} s={s} k={k} x={label.x} y={label.y} />
      ))}
    </div>
  );
}
