import { z } from "zod";
import { qtyNum } from "./qty";

const uuid = z.string().uuid();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");

export const PO_STATUSES = ["draft", "sent", "part_received", "received", "cancelled"] as const;
export type PoStatus = (typeof PO_STATUSES)[number];

export const PoLineSchema = z.object({
  variantId: uuid,
  qty: qtyNum(0.001),
  rate: z.number().min(0).max(100_000_000),
  taxPct: z.number().min(0).max(100).default(0),
});
export const PurchaseOrderSchema = z.object({
  partyId: uuid, date: date.optional(), expectedDate: date.nullable().optional(),
  godownId: uuid.nullable().optional(), note: z.string().trim().max(300).default(""),
  status: z.enum(["draft", "sent"]).default("sent"),
  lines: z.array(PoLineSchema).min(1, "Add at least one item").max(200),
});
export const PoReceiveSchema = z.object({
  godownId: uuid,
  lines: z.array(z.object({ variantId: uuid, qty: qtyNum(0.001) })).min(1, "Enter a quantity").max(200),
});
export const PoConvertSchema = z.object({
  godownId: uuid, vendorBillNo: z.string().trim().max(60).default(""),
  /** Goods counted in with this bill (they go into stock); goods received earlier but not yet billed are always added. Leave out to bill everything still due; send [] to bill only what was already received. */
  lines: z.array(z.object({ variantId: uuid, qty: qtyNum(0.001) })).max(200).optional(),
});
export const PoCancelSchema = z.object({ reason: z.string().trim().min(3, "Say why it is cancelled").max(300) });

export interface PurchaseOrderItem {
  id: string; number: string; status: PoStatus; partyId: string; partyName: string; date: string; expectedDate: string | null;
  qty: number; receivedQty: number; total: number;
}
export interface PurchaseOrderPage { items: PurchaseOrderItem[]; nextCursor: string | null; /** Rows on all pages; only when asked by page number. */ found?: number }
export interface PurchaseOrderLine { id: string; variantId: string; sku: string; label: string; qty: number; receivedQty: number; billedQty: number; rate: number; taxPct: number; taxable: number; tax: number; unit: string; hsn: string }
export interface PurchaseOrder extends PurchaseOrderItem {
  archived?: boolean;
  godownId: string | null; billId: string | null; billNumber: string | null; note: string; cancelReason: string; subtotal: number; tax: number; lines: PurchaseOrderLine[];
  /** The sales order, production order or job work whose material this order buys. */
  source?: { kind: "sales_order" | "production" | "job_work"; id: string; number: string } | null;
  /** Every live vendor bill made from this order. */
  bills: { id: string; number: string; total: number }[];
}
