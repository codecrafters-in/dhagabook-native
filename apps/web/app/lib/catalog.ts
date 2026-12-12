/** Small helpers shared by the catalogue screens. */
export function unitShort(name: string | null | undefined, code?: string | null): string {
  const n = (name ?? "").trim().toLowerCase();
  if (["meter", "metre", "mtr", "m"].includes(n) || (code ?? "").toUpperCase() === "MTR") return "m";
  if (["kg", "kilogram"].includes(n) || (code ?? "").toUpperCase() === "KG") return "kg";
  return (code || name || "").trim().toLowerCase();
}
/** "1,240 m" / "1,240" */
export const qtyText = (n: number, unit: string) => `${n.toLocaleString("en-IN")}${unit ? ` ${unit}` : ""}`;
export const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;
/** "₹148" while typing: keep digits and one dot only. */
export const digits = (v: string) => v.replace(/[^0-9.]/g, "");
/** A quantity being typed: digits and one decimal point, at most 3 decimals (12.5, 0.4). */
export const qtyDigits = (v: string) => { const [a = "", ...r] = digits(v).split("."); return r.length ? `${a}.${r.join("").slice(0, 3)}` : a; };
/** "₹1,26,500" (no paise unless there are some), as in the design. */
export const rs = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;
/** The unit every line shares ("m", "pcs"), or "" when the lines mix units or none is known. */
export const unitOf = (lines: { unit?: string }[]): string => { const u = new Set(lines.map((l) => l.unit ?? "")); return u.size === 1 ? [...u][0]! : ""; };
