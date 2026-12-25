import { z } from "zod";
import { qtyNum } from "./qty";

const uuid = z.string().uuid();
const note = z.string().trim().max(300).default("");
const qty = qtyNum(0.001);
const lines = <T extends z.ZodType>(l: T) => z.array(l).min(1, "Add at least one line").max(500);

export const ADJUST_REASONS = ["Damage", "Sample given", "Counting correction", "Opening stock", "Other"] as const;
export const AdjustSchema = z.object({
  godownId: uuid, note, reason: z.enum(ADJUST_REASONS).optional(),
  lines: lines(z.object({ variantId: uuid, qty: qtyNum(-1_000_000).refine((n) => n !== 0, "Quantity cannot be zero") })),
});
export const TransferSchema = z.object({
  fromGodownId: uuid, toGodownId: uuid, note, inTransit: z.boolean().default(false),
  lines: lines(z.object({ variantId: uuid, qty })),
}).refine((t) => t.fromGodownId !== t.toGodownId, { message: "Choose two different godowns", path: ["toGodownId"] });
/** Counted arrivals for a transfer on the way, per product. Sending no lines receives everything still due. */
export const TransferReceiveSchema = z.object({ lines: z.array(z.object({ variantId: uuid, qty })).max(300).default([]) });
export interface TransferLine { variantId: string; label: string; sent: number; received: number; due: number }
export interface TransferDetail extends TransferRow { lines: TransferLine[] }
export const CountSchema = z.object({
  godownId: uuid, note,
  lines: lines(z.object({ variantId: uuid, counted: qtyNum(0) })),
});
export const StockSettingsSchema = z.object({ allowNegative: z.boolean() });

export const BundleSchema = z.object({
  productId: uuid.optional(), colourId: uuid.nullable().optional(), name: z.string().trim().min(1).max(80), price: z.number().min(0).max(10_000_000).nullable().optional(),
  items: z.array(z.object({ productId: uuid.optional(), sizeId: uuid, colourId: uuid.nullable().optional(), qty: z.number().int().min(1).max(1000) })).min(1, "Add at least one size").max(40),
});
export const SetSchema = z.object({
  colourIds: z.array(uuid).max(60).optional(), sizeIds: z.array(uuid).max(60).optional(),
  name: z.string().trim().min(1).max(80), rule: z.enum(["per_colour", "per_size", "none"]), qtyEach: z.number().int().min(1).max(1000),
  pieces: z.array(z.object({ productId: uuid.optional(), customName: z.string().trim().min(1).max(60).optional(), qty: z.number().int().min(1).max(100), price: z.number().min(0).max(10_000_000).optional() }).refine((p) => !!p.productId !== !!p.customName, "A piece is a design or a custom name")).min(1, "Add at least one piece").max(12),
});
export const CustomBundleSchema = z.object({ name: z.string().trim().min(1).max(80), cells: z.array(z.object({ colourId: uuid.nullable(), sizeId: uuid, sets: z.number().int().min(1).max(1000) })).min(1, "Choose at least one colour and size").max(200) });
export const SetOverrideSchema = z.object({ colourId: uuid.nullable(), sizeId: uuid, pieceProductId: uuid, useProductId: uuid });
export interface SetInfo { colours: { id: string; name: string; hex: string | null }[]; sizes: { id: string; name: string }[]; overrides: { id: string; colourId: string | null; colour: string; sizeId: string; size: string; pieceProductId: string; piece: string; useProductId: string; use: string }[]; id: string; name: string; rule: "per_colour" | "per_size" | "none"; qtyEach: number; archived: boolean; bundles: number; made: number; pieces: { productId: string | null; custom?: boolean; designNo: string; name: string; qty: number; price: number }[] }
export const BundleMoveSchema = z.object({ godownId: uuid, count: z.number().int().min(1).max(1_000_000), note });

export interface StockLevelRow { variantId: string; godownId: string; qty: number; sku: string; designNo: string; name: string; size: string; colour: string | null }
export interface StockLevelPage { items: StockLevelRow[]; nextCursor: string | null }
export interface StockSummaryRow { godownId: string; godown: string; pieces: number; variants: number; bundles: number }
export interface StockMoveRow { id: string; docId: string; kind: string; variantId: string | null; bundleId: string | null; godownId: string; qty: number; expected: number | null; createdAt: string; label: string; note?: string; /** Total stock of this item after the movement, all godowns (history only). */ balance?: number; /** The invoice or bill that made this movement, when there is one. */ docNo?: string | null; docId2?: string | null; docKind?: string | null }
export interface StockDoc { id: string; kind: "adjust" | "transfer" | "count" | "make" | "open" | "sale" | "return" | "purchase" | "purchase_return" | "production" | "job_work"; fromGodownId: string | null; toGodownId: string | null; note: string; createdAt: string; moves: StockMoveRow[] }
export interface StockDocItem { id: string; kind: StockDoc["kind"]; fromGodownId: string | null; toGodownId: string | null; note: string; createdAt: string; lines: number }
export interface BundleInfo { id: string; productId: string; designNo: string; colourId: string | null; name: string; archived: boolean; setId?: string | null; price: number | null; extra: { name: string; qty: number; price: number }[]; items: { productId: string; piece: string; price: number; sizeId: string; size: string; colourId: string | null; colour: string; qty: number }[]; onHand: { godownId: string; qty: number }[]; imageUrl: string | null; thumbUrl: string | null; lqip: string | null }

// ---- stock screens ----
export const AlertSchema = z.object({ below: qtyNum(0) });
export const RollSchema = z.object({
  variantId: uuid, godownId: uuid, length: z.number().min(0.01).max(100_000), kind: z.enum(["roll", "cut"]).default("roll"),
  number: z.string().trim().min(1).max(30).optional(), addToStock: z.boolean().default(true),
});
export const RollPatchSchema = z.object({ status: z.enum(["free", "promised", "sold"]), promisedTo: z.string().trim().max(60).default("") });
export const CountStartSchema = z.object({ godownId: uuid, note });
export const CountScanSchema = z.object({ code: z.string().trim().min(1).max(60) });
export const CountLineSchema = z.object({ variantId: uuid, counted: qtyNum(0).nullable() });

/** One stock movement of a product (any colour and size) with the balance of that item right after it and the document that caused it. */
export interface ProductMoveRow { id: string; at: string; item: string; godown: string; kind: string; qty: number; balance: number; docNo: string | null; docHref: string | null; by: string; note: string }
export interface StockOverviewRow { variantId: string; productId: string; designNo: string; name: string; categoryId: string | null; size: string; colour: string | null; colourHex: string | null; onHand: number; promised: number; free: number; alertBelow: number; low: boolean; unit: string; /** Only under "All godowns": where the stock sits. */ byGodown?: { godown: string; qty: number }[] }
export interface StockOverview { kpis: { /** Goods on the way between godowns: out of the source, not yet at the destination. */ inTransit?: { unit: string; qty: number }[]; stockValue: number; totalOnHand: number; /** On hand per unit (m, pcs): pieces and metres are never added together. */ totals: { unit: string; qty: number }[]; designs: number; belowAlert: number; slowMoving: number }; items: StockOverviewRow[]; nextOffset: number | null; /** Rows on all pages. */ found: number }
export interface StockVariantHit { variantId: string; sku: string; label: string; qty: number; unit: string }
export interface TransferRow { id: string; docId: string; number: string; date: string; fromGodownId: string; from: string; toGodownId: string; to: string; items: number; qty: number; status: "transit" | "received" | "cancelled" }
export interface RollRow { id: string; number: string; kind: "roll" | "cut"; variantId: string; productId: string; designNo: string; name: string; colour: string | null; size: string; length: number; godownId: string; godown: string; status: "free" | "promised" | "sold"; promisedTo: string }
export interface CountSummary { id: string; number: string; godownId: string; godown: string; status: "open" | "posted" | "cancelled"; note: string; createdAt: string; counted: number; total: number }
export interface CountLine { variantId: string; sku: string; name: string; colour: string | null; size: string; category: string; rolls: string[]; scanned: string[]; system: number; counted: number | null; unit: string }
export interface CountDetail extends CountSummary { lines: CountLine[] }

/** What a bundle piece is called in a list: its size, or its colour when the bundle is one size across colours. */
export const bundlePart = (b: Pick<BundleInfo, "items">, i: BundleInfo["items"][number]): string =>
  (new Set(b.items.map((x) => x.productId)).size > 1 ? `${i.piece} ` : "") + (new Set(b.items.map((x) => x.colourId)).size > 1 ? (new Set(b.items.map((x) => x.sizeId)).size > 1 ? `${i.colour} ${i.size}` : i.colour) : i.size);
