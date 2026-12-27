import type { ComponentChildren } from 'preact';
import { useId, useLayoutEffect, useState } from 'preact/hooks';
import { Quoted } from './Quoted.tsx';
import { S } from './strings.ts';

/** Applies a new value and returns what is wrong with it, or nothing when it was accepted. */
export type Commit<T> = (value: T) => string[];

interface TextFieldProps {
  label: string;
  hideLabel?: boolean;
  value: string;
  unit?: string;
  multiline?: boolean;
  numeric?: boolean;
  /** Handles the finished text. Called on Enter and when the field loses focus. */
  commit: Commit<string>;
  step?: (text: string, delta: number) => string | undefined;
}

/**
 * Text is applied on Enter or on leaving the field. Text that is refused stays, with the reason below it,
 * and the document keeps its last good value.
 */
export function TextField(props: TextFieldProps) {
  const { value, commit } = props;
  const id = useId();
  const [text, setText] = useState(value);
  const [errors, setErrors] = useState<string[]>([]);
  const [accepted, setAccepted] = useState(0);
  // Runs before the next key press can arrive, so it never wipes newer text. It also runs after a commit that
  // changed nothing: 5.0 is the same number as 5 and is shown as the document has it.
  useLayoutEffect(() => {
    setText(value);
    setErrors([]);
  }, [value, accepted]);

  const finish = (next: string) => {
    const problems = next === value ? [] : commit(next);
    if (problems.length === 0) setAccepted((n) => n + 1);
    else setErrors(problems);
  };
  const common = {
    id,
    value: text,
    spellcheck: false,
    autocomplete: 'off',
    'data-dirty': text !== value,
    'aria-invalid': errors.length > 0,
    'aria-describedby': errors.length > 0 ? `${id}-error` : undefined,
    onInput: (e: Event) => setText((e.currentTarget as HTMLInputElement).value),
    onBlur: () => finish(text.trim()),
  } as const;
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Enter') finish(text.trim());
    const direction = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0;
    const next = direction && props.step?.(text, direction * (e.shiftKey ? 10 : 1));
    if (!next) return;
    e.preventDefault();
    setText(next);
    finish(next);
  };
  return (
    <div class="field">
      <label for={id} class={props.hideLabel ? 'visually-hidden' : undefined}>
        {props.label}
      </label>
      <span class="control">
        {props.multiline ? (
          <textarea {...common} rows={8} />
        ) : (
          <input
            {...common}
            type="text"
            inputMode={props.numeric ? 'decimal' : undefined}
            onKeyDown={onKeyDown}
          />
        )}
        {props.unit && <span class="unit">{props.unit}</span>}
      </span>
      {errors.length > 0 && (
        <p id={`${id}-error`} class="error" role="alert">
          <Quoted text={errors.join(' ')} />
        </p>
      )}
    </div>
  );
}

/** Number written the way JSON writes it, so what is typed is exactly what is saved. */
export function parseNumber(text: string): number | undefined {
  const value = text.trim() === '' ? Number.NaN : Number(text);
  return Number.isFinite(value) ? value : undefined;
}

export function NumberField(props: {
  label: string;
  hideLabel?: boolean;
  value: number;
  unit?: string;
  commit: Commit<number>;
}) {
  const { commit, value, ...rest } = props;
  return (
    <TextField
      {...rest}
      numeric
      value={String(value)}
      commit={(text) => {
        const n = parseNumber(text);
        if (n === undefined) return [S.notANumber(text)];
        return n === value ? [] : commit(n);
      }}
      step={(text, delta) => {
        const n = parseNumber(text);
        // Rounding hides binary noise such as 0.1 + 1 = 1.1 showing as 1.1000000000000001.
        return n === undefined ? undefined : String(Number((n + delta).toPrecision(12)));
      }}
    />
  );
}

export function SelectField(props: {
  label: string;
  hideLabel?: boolean;
  value: string;
  options: { value: string; label: string }[];
  /** The options are names out of the document, which stay out of the picture of a feedback report. */
  names?: boolean;
  onSelect: (value: string) => void;
}) {
  const id = useId();
  return (
    <div class="field">
      <label for={id} class={props.hideLabel ? 'visually-hidden' : undefined}>
        {props.label}
      </label>
      <span class="control">
        <select
          id={id}
          data-html2canvas-ignore={props.names}
          value={props.value}
          onChange={(e) => props.onSelect(e.currentTarget.value)}
        >
          {props.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </span>
    </div>
  );
}

export function Group(props: { label: string; children: ComponentChildren }) {
  return (
    <fieldset>
      <legend>{props.label}</legend>
      {props.children}
    </fieldset>
  );
}
