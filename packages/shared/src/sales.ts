import { z } from "zod";
import { DocBundleSchema, type DocBundle } from "./doc-bundles";
import { qtyNum } from "./qty";
import type { PartyPlace } from "./parties";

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
  /** GST cess on this line (tobacco, aerated drinks and similar goods); 0 for most textile goods. */
  cessPct: z.number().min(0).max(100).default(0),
});
/** A free-text charge on an invoice or bill (freight, packing, insurance). It is taxed like a service, has no stock and no item. */
export const ChargeSchema = z.object({
  label: z.string().trim().min(1, "Name the charge").max(80),
  sac: z.string().trim().regex(/^(\d{4}|\d{6}|\d{8})?$/, "SAC is 4, 6 or 8 digits").default(""),
  amount: z.number().positive("Enter the amount").max(10_000_000),
  taxPct: gstSlab.default(18),
  cessPct: z.number().min(0).max(100).default(0),
});
export type Charge = z.infer<typeof ChargeSchema>;
const stateCode = z.string().regex(/^\d{2}$/, "Use the 2-digit GST state code");
/** Where the goods of one document go. `main` = the customer's own billing address; otherwise one of his shops or godowns, or an address typed for this sale. */
export const ShipToSchema = z.object({
  main: z.boolean().default(false), label: z.string().trim().max(60).default(""), address: z.string().trim().max(300).default(""), city: z.string().trim().max(80).default(""), pincode: z.string().trim().max(10).default(""),
  contactName: z.string().trim().max(80).default(""), phone: z.string().trim().max(30).default(""),
}).refine((x) => x.main || !!x.address || !!x.city, "Write the delivery address");
export type ShipTo = z.infer<typeof ShipToSchema>;
/** Optional header fields of an invoice or vendor bill (design: agent, payment terms, place of supply, transporter, LR number). */
export const DocExtraSchema = z.object({
  agentId: uuid.nullable().optional(), agentCommissionPct: z.number().min(0).max(100).optional(),
  termsDays: z.number().int().min(0).max(365).optional(), placeOfSupply: stateCode.nullable().optional(),
  transporterId: uuid.nullable().optional(), lrNo: z.string().trim().max(40).default(""),
  /** Kind of supply for GSTR-1 (invoices) and tax payable by the buyer on reverse charge (vendor bills). */
  supplyType: z.enum(["regular", "sez_with_tax", "sez_without_tax", "export_with_tax", "export_without_tax", "deemed_export"]).optional(), reverseCharge: z.boolean().optional(),
  /** Delivery address of this document. Left out on an edit = unchanged; null = the customer's usual one. */
  shipTo: ShipToSchema.nullable().optional(),
  /** Bundles chosen on the document, shown as one row each. Left out on an edit = unchanged. */
  bundles: z.array(DocBundleSchema).max(50).optional(),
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
  charges: z.array(ChargeSchema).max(20).default([]),
  /** TCS under section 206C(1H), collected from the buyer on the value of the bill (0 unless you collect it). */
  tcsPct: z.number().min(0).max(10).default(0),
}).merge(DocExtraSchema);
export const BillSchema = InvoiceSchema.extend({ vendorBillNo: z.string().trim().max(60).default(""), vendorBillDate: date.nullable().optional(), /** The purchase order this bill is made from: its received goods are billed and not taken into stock again. */ purchaseOrderId: uuid.nullable().optional() });
/** A saved, unnumbered invoice or bill: the same fields, but nothing is required except a party, so half-finished work can be kept. */
export const DraftSchema = z.object({
  kind: z.enum(["invoice", "bill"]).default("invoice"), partyId: uuid, date: date.optional(), note: z.string().trim().max(300).default(""),
  book: z.enum(["gst", "ch"]).default("gst"), chPercent: z.number().min(0).max(99.99).default(0), godownId: uuid.nullable().optional(),
  vendorBillNo: z.string().trim().max(60).default(""), vendorBillDate: date.nullable().optional(), /** The purchase order a bill is for. */ purchaseOrderId: uuid.nullable().optional(),
  lines: z.array(SalesLineSchema).max(200).default([]),
  charges: z.array(ChargeSchema).max(20).default([]),
  tcsPct: z.number().min(0).max(10).default(0),
}).merge(DocExtraSchema);
export const FulfilSchema = z.object({ status: z.enum(["to_pack", "ready", "delivered"]) });
export const FREIGHT_TERMS = ["", "paid", "to_pay", "included"] as const;
export const FREIGHT_LABEL: Record<string, string> = { "": "Not set", paid: "Paid", to_pay: "To pay", included: "Included in the bill" };
export const DispatchSchema = z.object({ transporterId: uuid.nullable().optional(), lrNo: z.string().trim().max(40).default(""), vehicleNo: z.string().trim().max(20).default(""), dispatchedOn: date.nullable().optional(), /** The customer note printed on the document; left out = unchanged. */ note: z.string().trim().max(300).optional(), /** Bales or thaan count on the challan; left out = unchanged. */ bales: z.number().int().min(0).max(100000).optional(), freightTerms: z.enum(FREIGHT_TERMS).optional(), /** Left out = unchanged. */ shipTo: ShipToSchema.nullable().optional() });
export const ConvertSchema = z.object({ godownId: uuid.optional(), date: date.optional(), /** Where this part goes; left out = the address of the order. */ shipTo: ShipToSchema.nullable().optional(), /** Invoice only these quantities now; the rest stays open on the order. Leave out to invoice everything still pending. */ lines: z.array(z.object({ variantId: uuid, qty: z.number().positive().max(99999999) })).max(200).optional() });
/** The reason is optional for a quotation or order (a price offer); the service asks for one on invoices, bills and notes. */
export const CancelSchema = z.object({ reason: z.string().trim().max(300).default(""), /** Cancel the unfinished production of the cancelled sales orders too. */ production: z.boolean().default(false) });
/** Production not finished yet, made for a sales order that is being cancelled. */
export interface OpenProduction { id: string; number: string; item: string; status: string; step: string }
export const CreditNoteSchema = z.object({
  reason: z.string().trim().min(3, "Say why").max(300), godownId: uuid.nullable().optional(),
  lines: z.array(z.object({ variantId: uuid, qty: qtyNum(0.001) })).min(1).max(200),
});

/** A credit note for a price only: a rate difference or a discount after billing. `amount` is the value before tax. */
export const ValueNoteSchema = z.object({ type: z.enum(["rate_difference", "discount", "debit"]), amount: z.number().positive().max(100_000_000), reason: z.string().trim().min(3, "Say why").max(300) });
export interface Totals { subtotal: number; tax: number; cgst: number; sgst: number; igst: number; /** GST cess on the lines. */ cess: number; /** TCS collected from the buyer, added to the total. */ tcs: number; roundOff: number; total: number }
export interface CalcLine { qty: number; rate: number; taxPct: number; discPct?: number; taxable?: number; cessPct?: number }

/** Value of one line, to the paisa, after the line discount. `taxable` overrides it (used for the GST share of a split). */
export const lineTaxable = (l: CalcLine): number => r2(l.taxable ?? l.qty * l.rate * (1 - (l.discPct ?? 0) / 100));
/** Tax of one line. Within a state it is two equal halves, each rounded to the paisa (CGST = SGST on every line, as the portal expects), so it can differ from rate x value by a paisa. */
export const lineTax = (l: CalcLine, intra = false): number => intra ? r2(2 * r2(lineTaxable(l) * l.taxPct / 200)) : r2(lineTaxable(l) * l.taxPct / 100);
export const lineCess = (l: CalcLine): number => r2(lineTaxable(l) * (l.cessPct ?? 0) / 100);

/** Document totals. CH bills have no tax and no rounding. Intra-state tax is split evenly into CGST and SGST. */
export function computeTotals(lines: CalcLine[], opts: { book: "gst" | "ch"; intra: boolean; tcsPct?: number }): Totals {
  const subtotal = r2(lines.reduce((a, l) => a + lineTaxable(l), 0));
  if (opts.book === "ch") return { subtotal, tax: 0, cgst: 0, sgst: 0, igst: 0, cess: 0, tcs: 0, roundOff: 0, total: subtotal };
  const tax = r2(lines.reduce((a, l) => a + lineTax(l, opts.intra), 0)), cess = r2(lines.reduce((a, l) => a + lineCess(l), 0));
  const cgst = opts.intra ? r2(tax / 2) : 0, sgst = cgst, igst = opts.intra ? 0 : tax;
  const tcs = r2((subtotal + tax + cess) * (opts.tcsPct ?? 0) / 100);
  const raw = r2(subtotal + tax + cess + tcs), total = Math.round(raw);
  return { subtotal, tax, cgst, sgst, igst, cess, tcs, roundOff: r2(total - raw), total };
}

/** Split of a line value between GST and CH. The two parts always add back to the original, to the paisa. */
export function splitAmount(amount: number, chPercent: number): { gst: number; ch: number } {
  const gst = r2(amount * (100 - chPercent) / 100);
  return { gst, ch: r2(amount - gst) };
}

export type DocKind = "quotation" | "order" | "invoice" | "credit_note" | "bill" | "debit_note";
export interface SalesLine { id: string; variantId: string; sku: string; label: string; qty: number; rate: number; discPct: number; taxPct: number; taxable: number; tax: number; cessPct?: number; cess?: number; hsn: string; designNo: string; name: string; colour: string; size: string; hex: string | null; unit: string; /** On an order: already invoiced. */ dispatchedQty?: number; /** On an order: stock free to send now (on hand less other orders). */ availableQty?: number }
export type EinvStatus = "not_needed" | "pending" | "done";
export interface SalesDocItem {
  id: string; kind: DocKind; book: "gst" | "ch"; number: string; status: string; partyId: string; partyName: string; date: string; total: number; pairId: string | null;
  /** Money paid so far and still to come (invoice: received, bill: paid), after credit/debit notes. */
  paid: number; outstanding: number; /** Still to receive on the paired CH bill (0 unless the viewer has the CH right). */ chDue?: number; dueDate: string | null; validTill: string | null; qty: number; agentName: string | null;
  fulfil: "to_pack" | "ready" | "delivered"; einv: EinvStatus; note: string; against: string | null; againstId?: string | null; lrNo?: string; /** Date of the invoice or bill a credit/debit note is made against. */ againstDate?: string | null; vendorBillNo: string;
}
export interface SalesDocPage { items: SalesDocItem[]; nextCursor: string | null; /** Rows on all pages; only when asked by page number. */ found?: number }
export const SUPPLY_TYPES: Record<string, string> = { regular: "Regular sale", sez_with_tax: "SEZ, with tax", sez_without_tax: "SEZ, without tax", export_with_tax: "Export, with tax", export_without_tax: "Export, without tax (under bond)", deemed_export: "Deemed export" };
export interface SalesDoc extends SalesDocItem, Totals {
  /** Taken out of the lists; it still counts. */ archived?: boolean;
  /** Free-text charges on the bill (freight, packing), and the TCS rate that produced the TCS in the totals. */
  charges: Charge[]; tcsPct: number; bundles?: DocBundle[];
  taxWarning: string | null; placeOfSupply: string | null; chPercent: number | null; parentId: string | null; cancelReason: string; lines: SalesLine[];
  /** Why this saved invoice or purchase bill can no longer be edited, in plain words; empty when it can. */ editBlock?: string | null;
  supplyType?: string; reverseCharge?: boolean; agentId: string | null; agentCommissionPct: number; termsDays: number | null; transporterId: string | null; transporterName: string | null; lrNo: string; vehicleNo?: string; dispatchedOn?: string | null; bales?: number; freightTerms?: string;
  /** On a vendor bill: the purchase orders it was made from. */ purchaseOrders?: { id: string; number: string; status: string }[];
  irn: string; /** Signed QR text from the portal, when it was entered. */ irnQr?: string; ackNo: string; ackDate: string | null; vendorBillDate: string | null; partyGstin: string; partyAddress: string; partyCity: string; /** The customer's delivery address when it differs from the billing address (printed as SHIP TO). */ partyDelivery?: string; /** The address chosen on this document; null = the customer's usual one. */ shipTo?: ShipTo | null; partyPhone: string; godownId: string | null; related: (Pick<SalesDocItem, "id" | "kind" | "book" | "number" | "status" | "total"> & { /** Where those goods went: the name of the place, else its address; "" = the main address. */ deliver?: string })[]; credited: Record<string, number>; /** Receipts (or payments, for a bill) that settled part of this document. */ payments: { id: string; number: string; amount: number; date: string; mode: string }[] }
export interface SalesItem { thumbUrl: string | null; colourImage: boolean; /** Which price was used for the rate: the customer's price list name, or MRP. */ priceSource?: string; variantId: string; sku: string; label: string; designNo: string; name: string; colour: string; size: string; hex: string | null; rate: number; taxPct: number; stock: number; /** Promised on open sales orders and not yet invoiced. */ committed?: number; unit: string; /** A service or charge: no stock, never out of stock. */ service?: boolean; /** Price slab: above this net unit price the tax rate is slabPct. */ slabLimit?: number | null; slabPct?: number | null }
/** What the invoice form needs to know about the chosen customer or vendor. */
export interface PartyContext { id: string; name: string; gstin: string; stateCode: string | null; creditDays: number; creditLimit: number; agentId: string | null; agentName: string | null; /** The transporter this customer usually ships with. */ transporterId?: string | null; /** The godown the customer's goods usually leave from. */ godownId?: string | null; /** Set when the customer's own agent is archived: the sale is Direct until another agent is chosen. */ archivedAgentName?: string | null; agentCommissionPct: number; /** What they owe now, net of advances and credit notes; negative when they have credit with us. */ outstanding: number; /** Credit-note (or debit-note) value above what the documents were worth, not yet refunded. */ refundable: number; phone: string; /** Billing address, usual delivery address and the extra shops and godowns, to choose where goods go. */ address?: string; city?: string; pincode?: string; deliveryAddress?: string; places?: PartyPlace[] }
export interface DocSummary { billed: number; billedCount: number; unpaid: number; unpaidParties: number; /** Everything owed, old bills included: the one figure Home, Customers and Vendors show. */ owed: number; owedParties: number; einvPending: number; paid: number; paidCount: number; dueWeek: number; dueWeekCount: number; inputGst: number }
export type DraftInput = z.infer<typeof DraftSchema>;
export interface DraftInfo extends DraftInput { id: string; partyName: string; total: number; updatedAt: string }

/** What "Undo this sale" will cancel, in the order it is cancelled. */
/** One thing that has to be dealt with before something can be deleted, with the page where to do it. `step` orders them: lower numbers first. */
export interface DeleteBlocker { text: string; href: string; step?: number }
export interface UndoPlan { items: { label: string; number: string; href: string; /** Money on a receipt or payment that is cancelled with the sale. */ detail?: string }[]; /** Receipts that also paid other bills (or kept an advance): they are NOT cancelled, only their share of this sale is taken off. */ stays?: { label: string; number: string; href: string; text: string }[] }

/** Delivery challan: goods sent without (or before) an invoice, from an order or invoice or on its own. */
export const ChallanSchema = z.object({
  partyId: uuid, docId: uuid.nullable().optional(), date: date.optional(), transporterId: uuid.nullable().optional(),
  lrNo: z.string().trim().max(40).default(""), vehicleNo: z.string().trim().max(20).default(""), reason: z.string().trim().max(60).default("Supply of goods"), note: z.string().trim().max(300).default(""), shipTo: ShipToSchema.nullable().optional(),
  lines: z.array(z.object({ variantId: uuid, qty: z.number().positive().max(99999999), pieces: z.string().trim().max(200).default("") })).min(1).max(200),
});
export type ChallanInput = z.infer<typeof ChallanSchema>;
export interface ChallanRow { archived?: boolean; id: string; number: string; date: string; partyId: string; partyName: string; docId: string | null; docNumber: string | null; status: "open" | "cancelled"; qty: number; transporterName: string | null; lrNo: string }
/** What an order or invoice already has on challans: the open challans for its goods, and the quantity still left to send per line id. */
export interface ChallanCover { rows: ChallanRow[]; left: Record<string, number> }
export interface ChallanDoc extends ChallanRow { transporterId: string | null; vehicleNo: string; reason: string; note: string; partyAddress: string; partyDelivery?: string; shipTo?: ShipTo | null; partyGstin: string; lines: { id: string; variantId: string; label: string; unit: string; qty: number; pieces: string }[] }
