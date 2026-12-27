import type { Feature, PadFeature, PcadDocument, PrismFeature, RimFeature } from './types.ts';
import { inputsOf, isPrism, isRim } from './types.ts';

/** A prism and the rounds and bevels on it, in order. All of them are applied to the prism together. */
export interface Chain {
  prism: PrismFeature;
  rims: RimFeature[];
}

/** The chain that ends with `f`, or undefined when it is not a prism or a rim. */
export function chainOf(doc: PcadDocument, f: Feature | undefined): Chain | undefined {
  const rims: RimFeature[] = [];
  let here = f;
  while (here && isRim(here)) {
    const { input } = here;
    rims.unshift(here);
    here = doc.features.find((g) => g.id === input);
  }
  return here && isPrism(here) ? { prism: here, rims } : undefined;
}

export function usersOf(doc: PcadDocument, id: string): Feature[] {
  return doc.features.filter((g) => inputsOf(g).includes(id));
}

/** The last rim of the chain through `f`, after which one more has its place. Stops where the chain forks. */
export function chainEnd(doc: PcadDocument, f: Feature): Feature {
  const users = usersOf(doc, f.id);
  if (doc.root === f.id || users.length !== 1 || !isRim(users[0])) return f;
  return chainEnd(doc, users[0]);
}

/** The document with every use of one solid, the root too, going to another one. */
export function redirected(doc: PcadDocument, from: string, to: string): PcadDocument {
  const swap = (id: string) => (id === from ? to : id);
  const features = doc.features.map((f): Feature => {
    if (!inputsOf(f).includes(from)) return f;
    if ('inputs' in f) return { ...f, inputs: f.inputs.map(swap) };
    return 'input' in f ? { ...f, input: swap(f.input) } : f;
  });
  return { ...doc, features, root: swap(doc.root) };
}

export interface Parts {
  pad: PadFeature;
  rims: RimFeature[];
}

/**
 * The pad of a pocket, or of a pad joined to the part, with the rims on it: a boolean whose only tool is the
 * chain right before it, which nothing else uses. The app shows them as one step. Nothing in the file marks them.
 */
export function partsOf(doc: PcadDocument, f: Feature | undefined): Parts | undefined {
  if ((f?.type !== 'subtract' && f?.type !== 'union') || f.inputs.length !== 2) return undefined;
  const [, tool] = f.inputs;
  const chain = chainOf(
    doc,
    doc.features.find((g) => g.id === tool),
  );
  if (chain?.prism.type !== 'pad') return undefined;
  const { prism: pad, rims } = chain;
  const parts = [pad, ...rims];
  const first = doc.features.indexOf(f) - parts.length;
  const own = parts.every(
    (p, i) => doc.features[first + i] === p && doc.root !== p.id && usersOf(doc, p.id).length === 1,
  );
  return own ? { pad, rims } : undefined;
}
