import { z } from "zod";

const uuid = z.string().uuid();
const note = z.string().trim().max(300).default("");
const qty = z.number().int().min(1).max(1_000_000);
const lines = <T extends z.ZodType>(l: T) => z.array(l).min(1, "Add at least one line").max(500);

export const AdjustSchema = z.object({
  godownId: uuid, note,
  lines: lines(z.object({ variantId: uuid, qty: z.number().int().min(-1_000_000).max(1_000_000).refine((n) => n !== 0, "Quantity cannot be zero") })),
});
export const TransferSchema = z.object({
  fromGodownId: uuid, toGodownId: uuid, note,
  lines: lines(z.object({ variantId: uuid, qty })),
}).refine((t) => t.fromGodownId !== t.toGodownId, { message: "Choose two different godowns", path: ["toGodownId"] });
export const CountSchema = z.object({
  godownId: uuid, note,
  lines: lines(z.object({ variantId: uuid, counted: z.number().int().min(0).max(1_000_000) })),
});
export const StockSettingsSchema = z.object({ allowNegative: z.boolean() });

export const BundleSchema = z.object({
  productId: uuid, colourId: uuid.nullable().optional(), name: z.string().trim().min(1).max(80),
  items: z.array(z.object({ sizeId: uuid, qty: z.number().int().min(1).max(1000) })).min(1, "Add at least one size").max(40),
});
export const BundleMoveSchema = z.object({ godownId: uuid, count: qty, note });

export interface StockLevelRow { variantId: string; godownId: string; qty: number; sku: string; designNo: string; name: string; size: string; colour: string | null }
export interface StockLevelPage { items: StockLevelRow[]; nextCursor: string | null }
export interface StockSummaryRow { godownId: string; godown: string; pieces: number; variants: number; bundles: number }
export interface StockMoveRow { id: string; docId: string; kind: string; variantId: string | null; bundleId: string | null; godownId: string; qty: number; expected: number | null; createdAt: string; label: string }
export interface StockDoc { id: string; kind: "adjust" | "transfer" | "count" | "make" | "open" | "sale" | "return" | "purchase" | "purchase_return"; fromGodownId: string | null; toGodownId: string | null; note: string; createdAt: string; moves: StockMoveRow[] }
export interface StockDocItem { id: string; kind: StockDoc["kind"]; fromGodownId: string | null; toGodownId: string | null; note: string; createdAt: string; lines: number }
export interface BundleInfo { id: string; productId: string; designNo: string; colourId: string | null; name: string; archived: boolean; items: { sizeId: string; size: string; qty: number }[]; onHand: { godownId: string; qty: number }[] }
