/** At most `digits` significant digits, without padding zeros. */
export function short(value: number, digits = 6): string {
  return String(Number(value.toPrecision(digits)));
}
