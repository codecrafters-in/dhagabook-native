import type { MasterKind } from "@dhagabook/shared";

export type FieldKind = "text" | "number" | "choice";
export interface MasterField { key: string; label: string; kind: FieldKind; placeholder?: string; options?: { value: string; label: string }[]; required?: boolean; max?: number }
export interface MasterConfig { kind: MasterKind; title: string; sub: string; noun: string; fields: MasterField[] }

const APPLIES = ["Sales and purchase", "Sales only", "Purchase only"].map((v) => ({ value: v, label: v }));
/** The same fields as the web settings pages. */
export const MASTERS: Record<"taxes" | "godowns" | "units" | "terms", MasterConfig> = {
  taxes: { kind: "taxes", title: "Taxes and GST rates", sub: "Rates applied on products", noun: "tax rate", fields: [
    { key: "name", label: "Name", kind: "text", placeholder: "GST 28%", required: true }, { key: "rate", label: "Rate (%)", kind: "number", placeholder: "28", required: true },
    { key: "hsnDefault", label: "HSN code default", kind: "text", placeholder: "Optional", max: 10 }, { key: "appliesTo", label: "Applies to", kind: "choice", options: APPLIES },
  ] },
  godowns: { kind: "godowns", title: "Godowns and shops", sub: "Places where you keep stock", noun: "godown", fields: [
    { key: "name", label: "Name", kind: "text", placeholder: "Bhiwandi godown", required: true },
    { key: "kind", label: "Type", kind: "choice", options: [{ value: "godown", label: "Godown" }, { value: "shop", label: "Shop" }, { value: "agent", label: "Agent" }] },
    { key: "city", label: "City", kind: "text" }, { key: "inCharge", label: "In charge", kind: "text" }, { key: "address", label: "Address", kind: "text" },
  ] },
  units: { kind: "units", title: "Units", sub: "How you count and sell", noun: "unit", fields: [
    { key: "name", label: "Unit", kind: "text", required: true }, { key: "code", label: "Short", kind: "text", max: 10, required: true }, { key: "usedFor", label: "Used for", kind: "text" }, { key: "convertsTo", label: "Converts to", kind: "text" },
  ] },
  terms: { kind: "terms", title: "Payment terms", sub: "When customers and vendors should pay", noun: "payment term", fields: [
    { key: "name", label: "Name", kind: "text", required: true }, { key: "days", label: "Due (days after invoice)", kind: "number" },
    { key: "earlyDiscountPct", label: "Early payment discount %", kind: "number" }, { key: "earlyDiscountDays", label: "If paid within (days)", kind: "number" },
  ] },
};

/** Start values for the form, from an existing row or blank. */
export function masterStart(cfg: MasterConfig, row?: Record<string, unknown>): Record<string, string> {
  const o: Record<string, string> = {};
  for (const f of cfg.fields) {
    const v = row?.[f.key];
    o[f.key] = v == null ? (f.kind === "choice" ? (f.options?.[0]?.value ?? "") : f.kind === "number" && f.key === "days" && !row ? "0" : "") : String(v);
  }
  return o;
}

/** Check and build the body the API takes (numbers as numbers, empty optional text dropped to ""). */
export function masterBody(cfg: MasterConfig, v: Record<string, string>): { error: string } | { body: Record<string, unknown> } {
  const body: Record<string, unknown> = {};
  for (const f of cfg.fields) {
    const raw = (v[f.key] ?? "").trim();
    if (f.required && !raw) return { error: `Enter ${f.label.toLowerCase()}.` };
    if (f.kind === "number") {
      if (raw === "" ) { if (f.key === "days") body[f.key] = 0; else if (f.key.startsWith("early")) body[f.key] = 0; continue; }
      const n = Number(raw);
      if (!Number.isFinite(n) || n < 0) return { error: `${f.label} must be a number, zero or more.` };
      if (f.key === "rate" && n > 100) return { error: "A tax rate is at most 100%." };
      body[f.key] = n;
    } else if (f.key === "address") body[f.key] = raw || null;
    else body[f.key] = raw;
  }
  return { body };
}

/** One-line description of a row for the list. */
export function masterSub(kind: keyof typeof MASTERS, r: Record<string, unknown>, used: number): string {
  if (kind === "taxes") { const rate = Number(r.rate); return `${rate}% · ${rate === 0 ? "Nil rated" : `CGST ${rate / 2}% + SGST ${rate / 2}%`} · ${used} products`; }
  if (kind === "godowns") return [String(r.kind ?? "godown"), String(r.city || ""), String(r.inCharge || "")].filter(Boolean).join(" · ");
  if (kind === "units") return [String(r.code || ""), String(r.usedFor || ""), r.convertsTo ? `converts to ${String(r.convertsTo)}` : ""].filter(Boolean).join(" · ");
  const days = Number(r.days);
  const early = Number(r.earlyDiscountPct) > 0 ? ` · ${r.earlyDiscountPct}% if paid in ${r.earlyDiscountDays} days` : "";
  return `${r.onAgent ? "When agent collects" : days === 0 ? "Same day" : `${days} days after invoice`}${early} · ${used} parties`;
}

/** Numbering rows shown on web: GST book, no separate quotation/order rows. */
export const NUMBERING_ORDER = ["invoice", "challan", "credit_note", "receipt", "purchase_order", "bill", "debit_note", "payment"];
export const NUMBERING_NAMES: Record<string, string> = { invoice: "Quotes, orders and invoices", challan: "Challan", credit_note: "Credit note", receipt: "Receipt", purchase_order: "Purchase order", bill: "Vendor bill", debit_note: "Debit note", payment: "Payment made" };
export const prefixOf = (p: string): string => p.split("{")[0] ?? "";
