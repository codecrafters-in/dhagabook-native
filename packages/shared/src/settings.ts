import { z } from "zod";
import { accessText, can, LEVELS, ROLE_AREAS, type Action, type Module, type RoleAccess, type TeamRole } from "./permissions";
import { ACCESS_ROLES, InviteRoleSchema, ROLE_INFO, ROLE_LABEL, type Role } from "./teams";

/** Per-team preference blocks of the Settings screens. Stored as JSON on team_company.prefs; defaults are the values shown in the design. */
const bool = z.boolean();
const str = (max = 120) => z.string().trim().max(max);

/** 250 KB of image is about 334k base64 characters; the Settings screen refuses larger files and so does the server. */
export const LOGO_MAX_CHARS = 340_000;
export const PREF_SCHEMAS = {
  branding: z.object({
    logo: z.string().max(LOGO_MAX_CHARS).regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/, "Logo must be a PNG, JPEG or WebP image").nullable(), template: z.enum(["classic", "modern", "simple", "photos"]),
    showUpiQr: bool, showTerms: bool,
    invoicePaper: str(40), challanPaper: str(40), footerNote: str(300),
  }),
  attributes: z.object({ details: z.array(str(40).min(1)).max(40) }),
  units: z.object({ trackRolls: bool, cutLength: bool }), // kept so saved data still reads; nothing in the app switches on them
  taxes: z.object({ priceBasedFivePct: bool, showTaxSeparate: bool }),
  language: z.object({ appLanguage: str(10), invoiceLanguage: str(40), itemNameAlso: str(40) }),
  printers: z.object({
    list: z.array(z.object({ name: str(60).min(1), useFor: str(60), paper: str(40) })).max(20),
    barcodeType: str(40), labelShow: str(60), perRow: z.number().int().min(1).max(6),
  }),
  whatsapp: z.object({ number: str(30) }),
  backup: z.object({ weeklyEmail: bool }),
  /** Optional parts of the menu. Off by default: a trader who never manufactures should not see Production. */
  modules: z.object({ production: bool, staff: bool, crm: bool, eInvoice: bool }),
  /** Goods value above which an e-way bill is needed: one limit for everyone, and a different one for the seller's own state (some states allow more within the state). */
  eway: z.object({ limit: z.number().int().min(0).max(1_000_000_000), stateLimits: z.record(z.string().regex(/^\d{2}$/), z.number().int().min(0).max(1_000_000_000)) }),
} as const;
export type PrefSection = keyof typeof PREF_SCHEMAS;
export const PREF_SECTIONS = Object.keys(PREF_SCHEMAS) as PrefSection[];
export type Prefs = { [K in PrefSection]: z.infer<(typeof PREF_SCHEMAS)[K]> };

export const PREF_DEFAULTS: Prefs = {
  branding: {
    logo: null, template: "modern", showUpiQr: true, showTerms: true,
    invoicePaper: "A4", challanPaper: "A5", footerNote: "",
  },
  attributes: { details: ["GSM", "Weave", "Count", "Season", "Finish"] },
  units: { trackRolls: true, cutLength: true },
  taxes: { priceBasedFivePct: true, showTaxSeparate: true },
  language: { appLanguage: "en", invoiceLanguage: "English", itemNameAlso: "ગુજરાતી" },
  printers: {
    list: [{ name: "TSC TE244 (USB)", useFor: "Barcode and QR labels", paper: "50 x 25 mm roll" }, { name: "HP LaserJet", useFor: "Bills and challans", paper: "A4" }, { name: "Thermal 3 inch", useFor: "POS receipts", paper: "3 inch roll" }],
    barcodeType: "Code 128", labelShow: "Name, color, price", perRow: 1,
  },
  whatsapp: { number: "" },
  backup: { weeklyEmail: false },
  modules: { production: false, staff: false, crm: false, eInvoice: false },
  eway: { limit: 50000, stateLimits: {} },
};
/** The e-way bill limit for a seller in this state (two-digit GST state code): the state's own limit when set, else the general one. */
export const ewayLimitFor = (e: Prefs["eway"] | undefined, sellerState?: string | null): number => (sellerState ? e?.stateLimits?.[sellerState] : undefined) ?? e?.limit ?? 50000;

/** The paper an owner can pick for printed documents. "3 inch" is the narrow counter receipt. */
export const PAPER_SIZES = ["A4", "A5", "3 inch"] as const;
export type PaperSize = (typeof PAPER_SIZES)[number];
/** Saved text such as "A5 landscape" or "3 inch" mapped to the paper that is really printed; anything unknown prints on A4. */
export const paperOf = (v: string | undefined | null): PaperSize => { const t = (v ?? "").toLowerCase(); return t.includes("3") || t.includes("thermal") ? "3 inch" : t.includes("a5") ? "A5" : "A4"; };

/** Languages offered in Settings > Language (code, native name), in the design's order. */
export const APP_LANGUAGES = [["en", "English"], ["gu", "ગુજરાતી"], ["hi", "हिन्दी"], ["mr", "मराठी"], ["pa", "ਪੰਜਾਬੀ"], ["bn", "বাংলা"], ["or", "ଓଡ଼ିଆ"], ["te", "తెలుగు"], ["kn", "ಕನ್ನಡ"], ["ta", "தமிழ்"], ["ml", "മലയാളം"]] as const;

/** Settings > Roles and access matrix. Built from the real permission table (ROLE_PERMISSIONS), so what is shown is what the server enforces. */
export type Access = "Full" | "Add and edit" | "Add only" | "View" | "No access";
export const ROLE_MATRIX_ROLES: readonly Role[] = ["owner", "manager", "accountant", "salesperson", "staff", "employee"];
const MATRIX_AREAS: { area: string; modules: readonly Module[] }[] = [...ROLE_AREAS.map((a) => ({ area: a.area, modules: [a.module] })), { area: "Team and roles", modules: ["team"] }];
export function accessOf(role: Role, modules: readonly Module[]): Access {
  const has = (a: Action) => modules.every((m) => can(role, m, a));
  if (!has("view")) return "No access";
  if (has("delete")) return "Full";
  if (has("edit")) return "Add and edit";
  if (has("create")) return "Add only";
  return "View";
}
/** What a ready-made role opens, as a start for a role of your own. */
export function readyAccess(role: string): RoleAccess {
  const out: RoleAccess = {};
  for (const { module: m } of ROLE_AREAS) { const l = [...LEVELS].reverse().find((x) => can(role, m, x === "full" ? "delete" : x)); if (l) out[m] = l; }
  return out;
}
/** The roles that can be chosen for someone, ready-made ones first, each with a line on what it opens. */
export const roleChoices = (own: readonly TeamRole[] = []): { value: string; label: string; info: string }[] =>
  [...ACCESS_ROLES.map((r) => ({ value: r as string, label: ROLE_LABEL[r], info: ROLE_INFO[r] })), ...own.map((r) => ({ value: r.id, label: r.name, info: accessText(r.access) }))];
export const ROLE_MATRIX: { area: string; access: Access[] }[] = MATRIX_AREAS.map((a) => ({ area: a.area, access: ROLE_MATRIX_ROLES.map((r) => accessOf(r, a.modules)) }));

export const UserInviteSchema = z.object({
  name: z.string().trim().min(1).max(80), email: z.string().trim().toLowerCase().email().max(254),
  phone: z.string().trim().max(30).default(""), role: InviteRoleSchema,
  godownId: z.string().uuid().nullable().optional(),
});
export interface TeamUser { id: string; kind: "member" | "invite"; name: string; email: string; phone: string; /** A ready-made role, or the id of one the company made (then roleName is its name). */ role: string; roleName: string | null; godown: string; lastSeen: string | null; status: "Active" | "Invited" }

// ---- WhatsApp Cloud API connection ----
export const WhatsappConnectSchema = z.object({ phoneNumberId: z.string().trim().regex(/^\d{8,20}$/, "The Phone number ID is only digits"), token: z.string().trim().min(20, "Paste the whole access token").max(1000), wabaId: z.string().trim().regex(/^(\d{8,20})?$/, "The WhatsApp Business Account ID is only digits").optional(), appSecret: z.string().trim().max(100).optional() });
export const WhatsappSecretSchema = z.object({ appSecret: z.string().trim().min(8, "Paste the whole app secret").max(100) });
export const WhatsappTestSchema = z.object({ to: z.string().trim().min(8).max(20) });
export const WhatsappSendSchema = z.object({
  to: z.string().trim().min(8).max(20), text: z.string().trim().min(1).max(1000),
  /** A PDF to send with `text` as its caption: base64, without the data: prefix. */
  pdf: z.object({ filename: z.string().trim().min(1).max(100), base64: z.string().min(100).max(3_800_000) }).optional(),
});
/** `error` is set when WhatsApp refused a message: the refusal is logged, so it comes back as a normal answer rather than a failed request. */
export interface WhatsappMessageRow { id: string; to: string; peer: string; direction: "out" | "in"; kind: string; body: string; status: string; error: string; at: string; partyName: string | null }
/** `webhook` is what to paste into the Meta app: the address, the verify token, and whether the app secret is saved (without it, incoming events are refused). */
export interface WhatsappStatus { error?: string; connected: boolean; displayNumber: string; verifiedName: string; sentThisMonth: number; receivedThisMonth: number; webhook: { path: string; verifyToken: string; secured: boolean; wabaId: string } | null; recent: WhatsappMessageRow[] }
