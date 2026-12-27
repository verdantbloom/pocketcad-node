import { effect, signal } from '@preact/signals';
import { wrap } from 'comlink';
import type { PcadDocument } from '../core/doc/types.ts';
import type { GeometryWorker, Rebuild } from '../worker/api.ts';
import { doc } from './store.ts';

export type GeometryState =
  | { state: 'loading' }
  | { state: 'failed'; message: string }
  | { state: 'ready'; busy: boolean; rebuild?: Rebuild };

export const geometry = signal<GeometryState>({ state: 'loading' });

const worker = new Worker(new URL('../worker/entry.ts', import.meta.url), { type: 'module' });
const remote = wrap<GeometryWorker>(worker);

function fail(reason: unknown): void {
  const text = reason instanceof Error ? reason.message : String(reason);
  geometry.value = { state: 'failed', message: `The geometry engine could not start: ${text}` };
}
worker.addEventListener('error', (e) => fail(e.message || 'its script did not load'));

let waiting: PcadDocument | undefined;
let running = false;

/** One rebuild at a time. While one runs, only the newest document waits, and an outdated result is dropped. */
async function request(next: PcadDocument): Promise<void> {
  waiting = next;
  if (running) return;
  running = true;
  try {
    while (waiting) {
      const current: PcadDocument = waiting;
      waiting = undefined;
      const before = geometry.value;
      if (before.state === 'ready') geometry.value = { ...before, busy: true };
      const rebuild = await remote.rebuild(current);
      if (!waiting) geometry.value = { state: 'ready', busy: false, rebuild };
    }
  } catch (e) {
    fail(e);
  } finally {
    running = false;
  }
}

effect(() => {
  void request(doc.value);
});

export function buildStl(): Promise<Uint8Array<ArrayBuffer>> {
  return remote.exportStl(doc.value);
}
