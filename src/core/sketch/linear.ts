/** Dense linear algebra for the sketch solver. Matrices are row-major. */

/**
 * Solves m * x = b for a symmetric positive definite m of n by n. Only its lower half is read, and it is
 * overwritten, as is b, which becomes x. Returns false when m is not positive definite.
 */
export function solveSymmetric(m: Float64Array, b: Float64Array, n: number): boolean {
  if (!factorise(m, n)) return false;
  for (let i = 0; i < n; i++) {
    let sum = b[i];
    for (let k = 0; k < i; k++) sum -= m[i * n + k] * b[k];
    b[i] = sum / m[i * n + i];
  }
  for (let i = n - 1; i >= 0; i--) {
    let sum = b[i];
    for (let k = i + 1; k < n; k++) sum -= m[k * n + i] * b[k];
    b[i] = sum / m[i * n + i];
  }
  return true;
}

/** Cholesky: replaces the lower half of m by the triangle whose product with its transpose is m. */
function factorise(m: Float64Array, n: number): boolean {
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let sum = m[i * n + j];
      for (let k = 0; k < j; k++) sum -= m[i * n + k] * m[j * n + k];
      if (i !== j) m[i * n + j] = sum / m[j * n + j];
      else if (sum > 0) m[i * n + i] = Math.sqrt(sum);
      else return false;
    }
  }
  return true;
}

/** A row is taken for zero below the first length, and a pivot for none below the second. */
const ZERO_ROW = 1e-12;
const NO_PIVOT = 1e-6;

/** Scales every row to length 1, leaving out rows that are zero. */
export function unitRows(rows: Float64Array[]): Float64Array[] {
  return rows.flatMap((row) => {
    const length = Math.hypot(...row);
    return length < ZERO_ROW ? [] : [row.map((v) => v / length)];
  });
}

/**
 * Orthonormal basis of the space spanned by rows of length 1. The longest remainder is taken each time, so
 * the basis stops where nothing but rounding is left.
 */
export function basisOf(unit: Float64Array[]): Float64Array[] {
  const rest = unit.map((row) => row.slice());
  const basis: Float64Array[] = [];
  for (;;) {
    let best = -1;
    let longest = NO_PIVOT;
    rest.forEach((row, i) => {
      const length = Math.sqrt(dot(row, row));
      if (length > longest) {
        longest = length;
        best = i;
      }
    });
    if (best < 0) return basis;
    const [pivot] = rest.splice(best, 1);
    // Once more against the whole basis: subtracting has left rounding errors in a short remainder.
    for (const b of basis) subtract(pivot, b);
    const length = Math.sqrt(dot(pivot, pivot));
    if (length <= NO_PIVOT) continue;
    for (let k = 0; k < pivot.length; k++) pivot[k] /= length;
    basis.push(pivot);
    for (const row of rest) subtract(row, pivot);
  }
}

export function dot(a: Float64Array, b: Float64Array): number {
  let sum = 0;
  for (let k = 0; k < a.length; k++) sum += a[k] * b[k];
  return sum;
}

/** Takes the part along the unit vector `along` out of `row`. */
function subtract(row: Float64Array, along: Float64Array): void {
  const s = dot(row, along);
  if (s !== 0) for (let k = 0; k < row.length; k++) row[k] -= s * along[k];
}
