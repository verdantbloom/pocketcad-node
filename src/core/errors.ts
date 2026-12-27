/** Error codes from the shared format (SPEC.md), plus E_KERNEL for a failure inside the geometry kernel. */
export type ErrorCode = 'E_INVALID' | 'E_UNSUPPORTED' | 'E_PROFILE' | 'E_EMPTY_RESULT' | 'E_KERNEL';

export interface Diagnostic {
  severity: 'error';
  code: ErrorCode;
  /** Id of the offending feature, when there is one. The message always contains it too. */
  featureId?: string;
  /** Field inside the feature, for example `x` or `points`. */
  field?: string;
  /** Entity or constraint inside a sketch. */
  part?: string;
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
