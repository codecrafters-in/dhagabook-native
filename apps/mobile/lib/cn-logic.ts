import { roundQty } from "@dhagabook/shared";

export type CnType = "return" | "rate_difference" | "discount" | "debit";
export const CN_TYPES: { value: CnType; label: string }[] = [
  { value: "return", label: "Goods returned" }, { value: "rate_difference", label: "Rate difference" },
  { value: "discount", label: "Extra discount" }, { value: "debit", label: "Extra charge (debit note)" },
];
export interface CnLine { variantId: string; qty: number; taxable: number; tax: number }

/** What can still come back on a line: sold less what earlier credit notes took back. */
export const leftToReturn = (qty: number, credited: number): number => Math.max(0, roundQty(qty - credited));

const r2 = (n: number) => Math.round(n * 100) / 100;
/** Credit value and tax for the quantities entered (the line's own taxable and tax spread per unit), as web does. */
export function returnValue(lines: CnLine[], back: Record<string, number>): { value: number; tax: number; total: number; picked: boolean } {
  let value = 0, tax = 0, picked = false;
  for (const l of lines) {
    const n = back[l.variantId] ?? 0;
    if (n > 0 && l.qty > 0) { picked = true; value += n * (l.taxable / l.qty); tax += n * (l.tax / l.qty); }
  }
  return { value: r2(value), tax: r2(tax), total: r2(value + tax), picked };
}

/** The same checks as web, in plain words. Empty string means ready to save. */
export function cnMissing(type: CnType, o: { picked: boolean; amount: string; reason: string }): string {
  const reason = o.reason.trim().length >= 3;
  if (type !== "return") return !(Number(o.amount) > 0) ? "Enter the amount to credit." : !reason ? "Write the reason." : "";
  return !o.picked ? "Enter how much came back." : !reason ? "Write the reason for the return." : "";
}

/** The request body: returns send lines and the godown (null = not back in stock); the other types send type, amount, reason. */
export function cnBody(type: CnType, o: { reason: string; amount: string; back: Record<string, number>; restock: boolean; godownId: string }) {
  if (type !== "return") return { path: "value-note" as const, body: { type, amount: Number(o.amount), reason: o.reason.trim() } };
  return { path: "credit-note" as const, body: { reason: o.reason.trim(), godownId: o.restock && o.godownId ? o.godownId : null, lines: Object.entries(o.back).filter(([, n]) => n > 0).map(([variantId, qty]) => ({ variantId, qty })) } };
}

export type CnSort = "new" | "old" | "high" | "low";
export function sortCn<T extends { date: string; total: number }>(xs: T[], by: CnSort): T[] {
  const c = [...xs];
  return c.sort((a, b) => by === "old" ? a.date.localeCompare(b.date) : by === "high" ? b.total - a.total : by === "low" ? a.total - b.total : b.date.localeCompare(a.date));
}
