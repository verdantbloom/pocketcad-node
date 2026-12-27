/** Error codes from the shared format (SPEC.md), plus E_KERNEL for a failure inside the geometry kernel. */
export type ErrorCode =
  'E_INVALID' | 'E_UNSUPPORTED' | 'E_PROFILE' | 'E_BROKEN_REF' | 'E_RIM' | 'E_EMPTY_RESULT' | 'E_KERNEL';

/** What is wrong with a round or bevel. `sides` names the edges at the fault, if any. */
export interface RimFault {
  why: 'lost' | 'taken' | 'wall' | 'runs-on' | 'used-up' | 'contact' | 'passed';
  sides: string[];
}

export interface Diagnostic {
  severity: 'error';
  code: ErrorCode;
  /** Id of the offending feature, when there is one. The message always contains it too. */
  featureId?: string;
  /** Field inside the feature, for example `x` or `points`. */
  field?: string;
  /** Entity or constraint inside a sketch. */
  part?: string;
  /** With E_RIM and E_BROKEN_REF, so that the interface can say it in its own words. */
  rim?: RimFault;
  message: string;
}

/** Carries every problem found, not only the first. */
export class PcadError extends Error {
  readonly diagnostics: Diagnostic[];

  constructor(diagnostics: Diagnostic[]) {
    super(diagnostics.map((d) => d.message).join('\n'));
    this.name = 'PcadError';
    this.diagnostics = diagnostics;
  }

  get code(): ErrorCode {
    return this.diagnostics[0].code;
  }
}
