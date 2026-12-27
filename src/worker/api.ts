import type { PcadDocument } from '../core/doc/types.ts';
import type { Diagnostic } from '../core/errors.ts';
import type { Box3 } from '../core/geom/mesh.ts';
import type { DisplayMesh } from './display.ts';
import type { Face } from './eval/evaluator.ts';

export interface Rebuild {
  diagnostics: Diagnostic[];
  blocked: string[];
  /** Time spent on geometry, without drawing. */
  milliseconds: number;
  result?: {
    volume: number;
    bbox: Box3;
    triangles: number;
    mesh: DisplayMesh;
    faces: Face[];
    /** For each triangle, which of the faces it belongs to. */
    facetOfTriangle: Uint32Array;
  };
}

export interface GeometryWorker {
  /** Loads the kernel. Rejects when WebAssembly is missing or the file cannot be fetched. */
  ready(): Promise<void>;
  rebuild(doc: PcadDocument): Promise<Rebuild>;
  exportStl(doc: PcadDocument): Promise<Uint8Array<ArrayBuffer>>;
}
