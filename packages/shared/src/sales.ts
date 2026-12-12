import { z } from "zod";
import { qtyNum } from "./qty";

const uuid = z.string().uuid();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
export const r2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

/** The GST slabs a line may carry. Anything else (13%, 7.5%) would make the whole return invalid on the portal. */
export const GST_SLABS = [0, 0.1, 0.25, 1, 1.5, 3, 5, 12, 18, 28, 40] as const;
const gstSlab = z.number().min(0).max(100).refine((n) => (GST_SLABS as readonly number[]).includes(n), "Use a valid GST rate: 0, 5, 12, 18 or 28");

export const SalesLineSchema = z.object({
  variantId: uuid,
  qty: qtyNum(0.001),
  rate: z.number().min(0).max(100_000_000),
  taxPct: gstSlab.default(0),
  discPct: z.number().min(0).max(100).default(0),
});
const stateCode = z.string().regex(/^\d{2}$/, "Use the 2-digit GST state code");
/** Optional header fields of an invoice or vendor bill (design: agent, payment terms, place of supply, transporter, LR number). */
export const DocExtraSchema = z.object({
  agentId: uuid.nullable().optional(), agentCommissionPct: z.number().min(0).max(100).optional(),
  termsDays: z.number().int().min(0).max(365).optional(), placeOfSupply: stateCode.nullable().optional(),
  transporterId: uuid.nullable().optional(), lrNo: z.string().trim().max(40).default(""),
});
export const SalesDocSchema = z.object({
  kind: z.enum(["quotation", "order"]),
  partyId: uuid, date: date.optional(), note: z.string().trim().max(300).default(""),
  chPercent: z.number().min(0).max(99.99).default(0), validTill: date.nullable().optional(),
  lines: z.array(SalesLineSchema).min(1, "Add at least one item").max(200),
}).merge(DocExtraSchema);
export const SalesDocPatchSchema = SalesDocSchema.omit({ kind: true });
export const InvoiceSchema = z.object({
  partyId: uuid, date: date.optional(), note: z.string().trim().max(300).default(""),
  book: z.enum(["gst", "ch"]).default("gst"),
  chPercent: z.number().min(0).max(99.99).default(0),
  godownId: uuid,
  lines: z.array(SalesLineSchema).min(1, "Add at least one item").max(200),
}).merge(DocExtraSchema);
export const BillSchema = InvoiceSchema.extend({ vendorBillNo: z.string().trim().max(60).default(""), vendorBillDate: date.nullable().optional(), /** The purchase order this bill is made from: its received goods are billed and not taken into stock again. */ purchaseOrderId: uuid.nullable().optional() });
/** A saved, unnumbered invoice or bill: the same fields, but nothing is required except a party, so half-finished work can be kept. */
export const DraftSchema = z.object({
  kind: z.enum(["invoice", "bill"]).default("invoice"), partyId: uuid, date: date.optional(), note: z.string().trim().max(300).default(""),
  book: z.enum(["gst", "ch"]).default("gst"), chPercent: z.number().min(0).max(99.99).default(0), godownId: uuid.nullable().optional(),
  vendorBillNo: z.string().trim().max(60).default(""), vendorBillDate: date.nullable().optional(),
  lines: z.array(SalesLineSchema).max(200).default([]),
}).merge(DocExtraSchema);
export const FulfilSchema = z.object({ status: z.enum(["to_pack", "ready", "delivered"]) });
export const ConvertSchema = z.object({ godownId: uuid.optional(), date: date.optional() });
/** The reason is optional for a quotation or order (a price offer); the service asks for one on invoices, bills and notes. */
export const CancelSchema = z.object({ reason: z.string().trim().max(300).default("") });
export const CreditNoteSchema = z.object({
  reason: z.string().trim().min(3, "Say why").max(300), godownId: uuid.nullable().optional(),
  lines: z.array(z.object({ variantId: uuid, qty: qtyNum(0.001) })).min(1).max(200),
});

export interface Totals { subtotal: number; tax: number; cgst: number; sgst: number; igst: number; roundOff: number; total: number }
export interface CalcLine { qty: number; rate: number; taxPct: number; discPct?: number; taxable?: number }

/** Value of one line, to the paisa, after the line discount. `taxable` overrides it (used for the GST share of a split). */
export const lineTaxable = (l: CalcLine): number => r2(l.taxable ?? l.qty * l.rate * (1 - (l.discPct ?? 0) / 100));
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
export interface SalesLine { id: string; variantId: string; sku: string; label: string; qty: number; rate: number; discPct: number; taxPct: number; taxable: number; tax: number; hsn: string; designNo: string; name: string; colour: string; size: string; hex: string | null; unit: string }
export type EinvStatus = "not_needed" | "pending" | "done";
export interface SalesDocItem {
  id: string; kind: DocKind; book: "gst" | "ch"; number: string; status: string; partyId: string; partyName: string; date: string; total: number; pairId: string | null;
  /** Money paid so far and still to come (invoice: received, bill: paid), after credit/debit notes. */
  paid: number; outstanding: number; /** Still to receive on the paired CH bill (0 unless the viewer has the CH right). */ chDue?: number; dueDate: string | null; validTill: string | null; qty: number; agentName: string | null;
  fulfil: "to_pack" | "ready" | "delivered"; einv: EinvStatus; note: string; against: string | null; /** Date of the invoice or bill a credit/debit note is made against. */ againstDate?: string | null; vendorBillNo: string;
}
export interface SalesDocPage { items: SalesDocItem[]; nextCursor: string | null }
export interface SalesDoc extends SalesDocItem, Totals {
  taxWarning: string | null; placeOfSupply: string | null; chPercent: number | null; parentId: string | null; cancelReason: string; lines: SalesLine[];
  agentId: string | null; agentCommissionPct: number; termsDays: number | null; transporterId: string | null; transporterName: string | null; lrNo: string;
  irn: string; ackNo: string; ackDate: string | null; vendorBillDate: string | null; partyGstin: string; partyAddress: string; partyCity: string; partyPhone: string; godownId: string | null; related: Pick<SalesDocItem, "id" | "kind" | "book" | "number" | "status" | "total">[]; credited: Record<string, number>; /** Receipts (or payments, for a bill) that settled part of this document. */ payments: { id: string; number: string; amount: number; date: string; mode: string }[] }
export interface SalesItem { thumbUrl: string | null; colourImage: boolean; variantId: string; sku: string; label: string; designNo: string; name: string; colour: string; size: string; hex: string | null; rate: number; taxPct: number; stock: number; unit: string; /** A service or charge: no stock, never out of stock. */ service?: boolean }
/** What the invoice form needs to know about the chosen customer or vendor. */
export interface PartyContext { id: string; name: string; gstin: string; stateCode: string | null; creditDays: number; creditLimit: number; agentId: string | null; agentName: string | null; /** Set when the customer's own agent is archived: the sale is Direct until another agent is chosen. */ archivedAgentName?: string | null; agentCommissionPct: number; /** What they owe now, net of advances and credit notes; negative when they have credit with us. */ outstanding: number; /** Credit-note (or debit-note) value above what the documents were worth, not yet refunded. */ refundable: number; phone: string }
export interface DocSummary { billed: number; billedCount: number; unpaid: number; unpaidParties: number; einvPending: number; paid: number; paidCount: number; dueWeek: number; dueWeekCount: number; inputGst: number }
export type DraftInput = z.infer<typeof DraftSchema>;
export interface DraftInfo extends DraftInput { id: string; partyName: string; total: number; updatedAt: string }

/** What "Undo this sale" will cancel, in the order it is cancelled. */
/** One thing that has to be dealt with before something can be deleted, with the page where to do it. `step` orders them: lower numbers first. */
export interface DeleteBlocker { text: string; href: string; step?: number }
export interface UndoPlan { items: { label: string; number: string; href: string; /** Money on a receipt or payment that is cancelled with the sale. */ detail?: string }[]; /** Receipts that also paid other bills (or kept an advance): they are NOT cancelled, only their share of this sale is taken off. */ stays?: { label: string; number: string; href: string; text: string }[] }
