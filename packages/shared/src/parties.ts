import { z } from "zod";
import { GSTIN_MESSAGES, gstinProblem, GST_STATES } from "./gstin";

export const PARTY_KINDS = ["customer", "vendor", "agent", "transporter"] as const;
/** What people read for a kind: a vendor is called a supplier everywhere on screen. */
export const partyWord = (kind: string): string => (kind === "vendor" ? "supplier" : kind);
export type PartyKind = (typeof PARTY_KINDS)[number];
const uuid = z.string().uuid();
const money = z.number().min(0).max(100_000_000_000);

export const GstinSchema = z.string().trim().toUpperCase().superRefine((g, ctx) => {
  if (!g) return;
  const p = gstinProblem(g);
  if (p) ctx.addIssue({ code: "custom", message: GSTIN_MESSAGES[p] });
});
const stateCode = z.string().refine((s) => s in GST_STATES, "Unknown state code");

const panField = z.string().trim().toUpperCase().regex(/^([A-Z]{5}[0-9]{4}[A-Z])?$/, "PAN looks like AAAAA9999A");
const ifscField = z.string().trim().toUpperCase().regex(/^([A-Z]{4}0[A-Z0-9]{6})?$/, "IFSC looks like HDFC0001234");
export const ExtraFieldSchema = z.object({ label: z.string().trim().min(1).max(40), value: z.string().trim().max(200) });
export const COMMISSION_BASES = ["payment", "billing"] as const;
/** Old dues entered on the party form; saved as one dated opening bill ("Opening balance"). Amount 0 removes it. */
export const PartyOpeningSchema = z.object({ amount: money, type: z.enum(["receivable", "payable"]), book: z.enum(["gst", "ch"]).default("gst"), billDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() });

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
  transporterId: uuid.nullable().optional(),
  godownId: uuid.nullable().optional(),
  creditDays: z.number().int().min(0).max(365).default(0),
  notes: z.string().trim().max(500).default(""),
  pan: panField.default(""),
  contactPerson: z.string().trim().max(80).default(""),
  deliveryAddress: z.string().trim().max(300).default(""),
  creditLimit: money.default(0),
  bankAccountName: z.string().trim().max(80).default(""),
  bankAccountNo: z.string().trim().max(30).default(""),
  bankIfsc: ifscField.default(""),
  commissionRate: z.number().min(0).max(100).default(0),
  commissionBasis: z.enum(COMMISSION_BASES).default("payment"),
  extra: z.array(ExtraFieldSchema).max(20).default([]),
  opening: PartyOpeningSchema.optional(),
  /** Set to save even though another party has the same phone number. */
  force: z.boolean().optional(),
});
/** A patch changes only what it names: the defaults of the create form must not reset the other fields. */
const patchShape = Object.fromEntries(Object.entries(PartySchema.shape).map(([k, v]) => [k, v instanceof z.ZodDefault ? (v as z.ZodDefault<z.ZodType>).unwrap() : v])) as unknown as { [K in keyof typeof PartySchema.shape]: z.ZodType };
export const PartyPatchSchema = z.object(patchShape).partial().extend({ archived: z.boolean().optional() });

export const PartyListQuerySchema = z.object({
  q: z.string().trim().max(60).optional(),
  kind: z.enum(PARTY_KINDS).optional(),
  /** One city, or several separated by "|". */
  city: z.string().trim().max(1000).optional(),
  /** One agent id, or several separated by commas; `none` is customers with no agent. */
  agentId: z.string().max(2000).refine((v) => { const p = v.split(","); return p.length <= 50 && p.every((x) => x === "none" || uuid.safeParse(x).success); }, "Not a valid list of ids").optional(),
  hasBalance: z.enum(["0", "1"]).optional(),
  archived: z.enum(["0", "1", "only"]).optional(),
  cursor: z.string().max(200).optional(),
  /** Page number, instead of a cursor; the answer then has `found`, the rows on all pages. */
  page: z.coerce.number().int().min(1).max(100000).optional(),
  /** Used with `page`. */
  sort: z.enum(["new", "name", "balance"]).optional(),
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
  /** Saved with the account in the same call. */
  last4: z.string().trim().regex(/^[0-9]{0,4}$/, "Four digits").default(""),
  note: z.string().trim().max(60).default(""),
});

/** A change to an account names only what it changes. Not `AccountSchema.partial()`: zod 4 still fills the defaults (opening 0, book GST) into a partial, so a rename wiped the opening balance. */
export const AccountPatchSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  openingAmount: z.number().min(-100_000_000_000).max(100_000_000_000).optional(),
  openingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  archived: z.boolean().optional(),
  /** Bank details printed on invoices when this is the default bank account. */
  bankName: z.string().trim().max(80).optional(),
  accountNo: z.string().trim().regex(/^(\d{6,30})?$/, "Account number is digits only").optional(),
  ifsc: z.string().trim().toUpperCase().regex(/^([A-Z]{4}0[A-Z0-9]{6})?$/, "IFSC looks like SBIN0001234").optional(),
  upiId: z.string().trim().max(80).optional(),
  isDefaultBank: z.boolean().optional(),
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

export interface OpeningBill { id: string; book: Book; type: "receivable" | "payable"; amount: number; billDate: string; dueDate: string | null; ref: string; /** Received (or paid) against it so far: it cannot be lowered below this. */ settled?: number }
export interface AgeingRow { partyId: string; name: string; notDue: number; d1_30: number; d31_60: number; d61_90: number; d90: number; total: number; /** The party is archived (hidden from the Customers list); chasing lists leave it out. */ archived?: boolean }
export interface AccountInfo { id: string; name: string; kind: "cash" | "bank"; book: Book; openingAmount: number; openingDate: string; archived: boolean; bankName: string; accountNo: string; ifsc: string; upiId: string; isDefaultBank: boolean }

export interface PartyListItem { id: string; name: string; kinds: PartyKind[]; phone: string; city: string; gstin: string; archived: boolean }
/** One row of a Customers / Vendors / Agents / Transporters list. `owes` = they owe us (open bills), `owe` = we owe them. */
export interface PartyRow extends PartyListItem {
  agentName: string; creditDays: number; owes: number; owe: number; /** Money received from (advIn) or paid to (advOut) this party that is not set against any bill, beyond what they owe. */ advIn?: number; advOut?: number; lastBill: string | null;
  commissionRate: number; commissionBasis: "payment" | "billing"; customers: number; salesMonth: number; commissionDue: number;
  /** Transporters only: e-way bills made with them this month, the last date a bill was sent through them, and the places they usually deliver to. */
  ewayMonth?: number; lastUsed?: string | null; destinations?: string;
}
export interface PartyPage { items: PartyRow[]; nextCursor: string | null; /** Rows on all pages; only when asked by page number. */ found?: number }
export interface PartyDetail extends PartyListItem {
  email: string; stateCode: string | null; address: string; pincode: string; pricelistId: string | null; agentId: string | null; transporterId: string | null; godownId: string | null; creditDays: number; notes: string; openings: OpeningBill[]; receivable: number; payable: number;
  pan: string; contactPerson: string; deliveryAddress: string; creditLimit: number; bankAccountName: string; bankAccountNo: string; bankIfsc: string; commissionRate: number; commissionBasis: "payment" | "billing"; extra: { label: string; value: string }[];
  pricelistName: string; agentName: string; owes: number; owe: number; /** Money received from (advIn) or paid to (advOut) this party that is not set against any bill, beyond what they owe. */ advIn?: number; advOut?: number; lastBill: string | null; lastPayment: { amount: number; date: string } | null;
}
export interface PartySummary { count: number; business: number; retail: number; owed: number; owedParties: number; overdue: number; overdueParties: number; dueWeek: number; dueWeekBills: number; commissionDue: number; commissionAgents: number; cities: string[]; /** Part of `owed` that belongs to archived parties (still owing), and how many. */ archivedOwed?: number; archivedOwedParties?: number; /** Received or paid in advance, not yet set against a bill. */ advances?: number }
export interface ItemBought { label: string; qty: number; amount: number; last: string }

/** An extra address (ship-to branch) or contact person of a party. */
export const PartyPlaceSchema = z.object({
  kind: z.enum(["address", "contact"]), label: z.string().trim().max(60).default(""), contactName: z.string().trim().max(80).default(""), phone: z.string().trim().max(30).default(""),
  address: z.string().trim().max(300).default(""), city: z.string().trim().max(80).default(""), pincode: z.string().trim().max(10).default(""),
});
export type PartyPlaceInput = z.infer<typeof PartyPlaceSchema>;
export interface PartyPlace extends PartyPlaceInput { id: string }
