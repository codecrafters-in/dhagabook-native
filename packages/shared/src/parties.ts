import { z } from "zod";
import { GSTIN_MESSAGES, gstinProblem, GST_STATES } from "./gstin";

export const PARTY_KINDS = ["customer", "vendor", "agent", "transporter"] as const;
export type PartyKind = (typeof PARTY_KINDS)[number];
const uuid = z.string().uuid();
const money = z.number().min(0).max(100_000_000_000);

export const GstinSchema = z.string().trim().toUpperCase().superRefine((g, ctx) => {
  if (!g) return;
  const p = gstinProblem(g);
  if (p) ctx.addIssue({ code: "custom", message: GSTIN_MESSAGES[p] });
});
const stateCode = z.string().refine((s) => s in GST_STATES, "Unknown state code");

export const PartySchema = z.object({
  name: z.string().trim().min(1).max(120),
  kinds: z.array(z.enum(PARTY_KINDS)).min(1).max(4),
  phone: z.string().trim().max(30).default(""),
  email: z.string().trim().max(254).default(""),
  gstin: GstinSchema.default(""),
  stateCode: stateCode.nullable().optional(),
  address: z.string().trim().max(300).default(""),
  city: z.string().trim().max(80).default(""),
  pincode: z.string().trim().max(10).default(""),
  pricelistId: uuid.nullable().optional(),
  agentId: uuid.nullable().optional(),
  creditDays: z.number().int().min(0).max(365).default(0),
  notes: z.string().trim().max(500).default(""),
  /** Set to save even though another party has the same phone number. */
  force: z.boolean().optional(),
});
export const PartyPatchSchema = PartySchema.partial().extend({ archived: z.boolean().optional() });

export const PartyListQuerySchema = z.object({
  q: z.string().trim().max(60).optional(),
  kind: z.enum(PARTY_KINDS).optional(),
  archived: z.enum(["0", "1"]).optional(),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const BOOKS = ["gst", "ch"] as const;
export type Book = (typeof BOOKS)[number];
export const OpeningSchema = z.object({
  book: z.enum(BOOKS).default("gst"),
  type: z.enum(["receivable", "payable"]),
  amount: money.refine((n) => n > 0, "Amount must be more than zero"),
  billDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD"),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  ref: z.string().trim().max(60).default(""),
});

export const AccountSchema = z.object({
  name: z.string().trim().min(1).max(80),
  kind: z.enum(["cash", "bank"]),
  book: z.enum(BOOKS).default("gst"),
  openingAmount: z.number().min(-100_000_000_000).max(100_000_000_000).default(0),
  openingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  archived: z.boolean().optional(),
});

export const PartyImportRowSchema = z.object({
  name: z.string().trim().min(1).max(120),
  kind: z.string().trim().max(60).optional(),
  phone: z.string().trim().max(30).optional(),
  email: z.string().trim().max(254).optional(),
  gstin: z.string().trim().max(15).optional(),
  address: z.string().trim().max(300).optional(),
  city: z.string().trim().max(80).optional(),
  pincode: z.string().trim().max(10).optional(),
  creditDays: z.coerce.number().int().min(0).max(365).optional(),
  openingAmount: z.coerce.number().min(0).max(100_000_000_000).optional(),
  openingType: z.string().trim().optional(),
  openingDate: z.string().trim().optional(),
  book: z.string().trim().optional(),
});
export const PartyImportSchema = z.object({ rows: z.array(z.unknown()).min(1).max(500) });

export interface PartyListItem { id: string; name: string; kinds: PartyKind[]; phone: string; city: string; gstin: string; archived: boolean }
export interface PartyPage { items: PartyListItem[]; nextCursor: string | null }
export interface OpeningBill { id: string; book: Book; type: "receivable" | "payable"; amount: number; billDate: string; dueDate: string | null; ref: string }
export interface PartyDetail extends PartyListItem { email: string; stateCode: string | null; address: string; pincode: string; pricelistId: string | null; agentId: string | null; creditDays: number; notes: string; openings: OpeningBill[]; receivable: number; payable: number }
export interface AgeingRow { partyId: string; name: string; notDue: number; d1_30: number; d31_60: number; d61_90: number; d90: number; total: number }
export interface AccountInfo { id: string; name: string; kind: "cash" | "bank"; book: Book; openingAmount: number; openingDate: string; archived: boolean }
