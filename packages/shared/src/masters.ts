import { z } from "zod";

const name = z.string().trim().min(1).max(60);
const sort = z.number().int().min(0).max(100000).optional();
const archived = z.boolean().optional();

/** Per-team lists the owner can customise. `table` is the Postgres table; the schemas are what create/update accept. */
export const MASTER_KINDS = ["sizes", "colours", "categories", "units", "godowns", "taxes", "terms"] as const;
export type MasterKind = (typeof MASTER_KINDS)[number];

export const MASTER_SCHEMAS = {
  sizes: z.object({ name, sort, archived }),
  colours: z.object({ name, hex: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable().optional(), sort, archived }),
  categories: z.object({ name, parentId: z.string().uuid().nullable().optional(), sort, archived }),
  units: z.object({ name, code: z.string().trim().min(1).max(10).optional(), usedFor: z.string().trim().max(80).optional(), convertsTo: z.string().trim().max(80).optional(), sort, archived }),
  godowns: z.object({ name, kind: z.enum(["godown", "shop", "agent"]).optional(), address: z.string().trim().max(300).nullable().optional(), city: z.string().trim().max(80).optional(), inCharge: z.string().trim().max(80).optional(), sort, archived }),
  taxes: z.object({ name, rate: z.number().min(0).max(100), hsnDefault: z.string().trim().max(10).optional(), appliesTo: z.string().trim().max(40).optional(), sort, archived }),
  terms: z.object({ name, days: z.number().int().min(0).max(365), earlyDiscountPct: z.number().min(0).max(100).optional(), earlyDiscountDays: z.number().int().min(0).max(365).optional(), onAgent: z.boolean().optional(), sort, archived }),
} as const satisfies Record<MasterKind, z.ZodType>;

export const MASTER_LABELS: Record<MasterKind, string> = {
  sizes: "Sizes", colours: "Colours", categories: "Categories", units: "Units", godowns: "Godowns and shops", taxes: "Tax rates", terms: "Payment terms",
};

export interface MasterItem { id: string; name: string; sort: number; archived: boolean; [extra: string]: unknown }

export const CompanySchema = z.object({
  legalName: z.string().trim().max(120).default(""),
  gstin: z.string().trim().toUpperCase().regex(/^([0-9A-Z]{15})?$/, "GSTIN has 15 characters").default(""),
  address: z.string().trim().max(300).default(""),
  city: z.string().trim().max(80).default(""),
  state: z.string().trim().max(80).default(""),
  pincode: z.string().trim().max(10).default(""),
  phone: z.string().trim().max(30).default(""),
  email: z.string().trim().max(254).default(""),
  fyStartMonth: z.number().int().min(1).max(12).default(4),
  tradeName: z.string().trim().max(120).default(""),
  pan: z.string().trim().toUpperCase().regex(/^([A-Z]{5}[0-9]{4}[A-Z])?$/, "PAN looks like ABCDE1234F").default(""),
  bankName: z.string().trim().max(80).default(""), bankHolder: z.string().trim().max(120).default(""), bankAccount: z.string().trim().max(30).default(""),
  bankIfsc: z.string().trim().toUpperCase().regex(/^([A-Z]{4}0[A-Z0-9]{6})?$/, "IFSC looks like SBIN0001234").default(""),
  upiId: z.string().trim().max(80).default(""),
  booksLockedTill: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/).default(""),
});
export type Company = z.infer<typeof CompanySchema>;

export const NumberingPatchSchema = z.object({
  pattern: z.string().trim().min(3).max(40).regex(/\{#{3,8}\}/, "Pattern needs a number part like {####}").optional(),
  resetFy: z.boolean().optional(),
  /** The number the next document gets. May only go up, so a number is never issued twice. */
  next: z.number().int().min(1).max(99_999_999).optional(),
});
export interface NumberingSeries { id: string; docType: string; book: "gst" | "ch"; pattern: string; resetFy: boolean; next: number; preview: string }

export const MemberPatchSchema = z.object({
  role: z.enum(["manager", "salesperson", "accountant", "staff"]).optional(),
  chAccess: z.boolean().optional(),
  chManager: z.boolean().optional(),
});
