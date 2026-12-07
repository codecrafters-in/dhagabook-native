/** EAN-13 check digit for the first 12 digits. */
export function ean13CheckDigit(first12: string): number {
  if (!/^\d{12}$/.test(first12)) throw new Error("EAN-13 needs 12 digits");
  const sum = [...first12].reduce((s, d, i) => s + Number(d) * (i % 2 === 0 ? 1 : 3), 0);
  return (10 - (sum % 10)) % 10;
}
export function isValidEan13(code: string): boolean {
  return /^\d{13}$/.test(code) && ean13CheckDigit(code.slice(0, 12)) === Number(code[12]);
}
/** In-store code (leading 2 is reserved for internal use): "2" + 11-digit running number + check digit. */
export function makeEan13(n: number): string {
  const body = `2${String(n).padStart(11, "0")}`;
  return body + ean13CheckDigit(body);
}
