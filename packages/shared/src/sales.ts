import { z } from "zod";

const uuid = z.string().uuid();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
export const r2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

export const SalesLineSchema = z.object({
  variantId: uuid,
  qty: z.number().int().min(1).max(1_000_000),
  rate: z.number().min(0).max(100_000_000),
  taxPct: z.number().min(0).max(100).default(0),
});
export const SalesDocSchema = z.object({
  kind: z.enum(["quotation", "order"]),
  partyId: uuid, date: date.optional(), note: z.string().trim().max(300).default(""),
  chPercent: z.number().min(0).max(99.99).default(0),
  lines: z.array(SalesLineSchema).min(1, "Add at least one item").max(200),
});
export const SalesDocPatchSchema = SalesDocSchema.omit({ kind: true });
export const InvoiceSchema = z.object({
  partyId: uuid, date: date.optional(), note: z.string().trim().max(300).default(""),
  book: z.enum(["gst", "ch"]).default("gst"),
  chPercent: z.number().min(0).max(99.99).default(0),
  godownId: uuid,
  lines: z.array(SalesLineSchema).min(1, "Add at least one item").max(200),
});
export const BillSchema = InvoiceSchema.extend({ vendorBillNo: z.string().trim().max(60).default("") });
export const ConvertSchema = z.object({ godownId: uuid.optional(), date: date.optional() });
export const CancelSchema = z.object({ reason: z.string().trim().min(3, "Say why it is cancelled").max(300) });
export const CreditNoteSchema = z.object({
  reason: z.string().trim().min(3, "Say why").max(300), godownId: uuid.nullable().optional(),
  lines: z.array(z.object({ variantId: uuid, qty: z.number().int().min(1).max(1_000_000) })).min(1).max(200),
});

export interface Totals { subtotal: number; tax: number; cgst: number; sgst: number; igst: number; roundOff: number; total: number }
export interface CalcLine { qty: number; rate: number; taxPct: number; taxable?: number }

/** Value of one line, to the paisa. `taxable` overrides qty x rate (used for the GST share of a split). */
export const lineTaxable = (l: CalcLine): number => r2(l.taxable ?? l.qty * l.rate);
export const lineTax = (l: CalcLine): number => r2(lineTaxable(l) * l.taxPct / 100);

/** Document totals. CH bills have no tax and no rounding. Intra-state tax is split evenly into CGST and SGST. */
export function computeTotals(lines: CalcLine[], opts: { book: "gst" | "ch"; intra: boolean }): Totals {
  const subtotal = r2(lines.reduce((a, l) => a + lineTaxable(l), 0));
  if (opts.book === "ch") return { subtotal, tax: 0, cgst: 0, sgst: 0, igst: 0, roundOff: 0, total: subtotal };
  const tax = r2(lines.reduce((a, l) => a + lineTax(l), 0));
  const cgst = opts.intra ? r2(tax / 2) : 0, sgst = opts.intra ? r2(tax - cgst) : 0, igst = opts.intra ? 0 : tax;
  const raw = r2(subtotal + tax), total = Math.round(raw);
  return { subtotal, tax, cgst, sgst, igst, roundOff: r2(total - raw), total };
}

/** Split of a line value between GST and CH. The two parts always add back to the original, to the paisa. */
export function splitAmount(amount: number, chPercent: number): { gst: number; ch: number } {
  const gst = r2(amount * (100 - chPercent) / 100);
  return { gst, ch: r2(amount - gst) };
}

export type DocKind = "quotation" | "order" | "invoice" | "credit_note" | "bill" | "debit_note";
export interface SalesLine { id: string; variantId: string; sku: string; label: string; qty: number; rate: number; taxPct: number; taxable: number; tax: number }
export interface SalesDocItem { id: string; kind: DocKind; book: "gst" | "ch"; number: string; status: string; partyId: string; partyName: string; date: string; total: number; pairId: string | null }
export interface SalesDocPage { items: SalesDocItem[]; nextCursor: string | null }
export interface SalesDoc extends SalesDocItem, Totals { dueDate: string | null; placeOfSupply: string | null; chPercent: number | null; parentId: string | null; cancelReason: string; note: string; lines: SalesLine[]; related: Pick<SalesDocItem, "id" | "kind" | "book" | "number" | "status" | "total">[]; credited: Record<string, number> }
export interface SalesItem { variantId: string; sku: string; label: string; rate: number; taxPct: number; stock: number }
