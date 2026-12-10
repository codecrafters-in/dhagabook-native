import { z } from "zod";

/** Per-team preference blocks of the Settings screens. Stored as JSON on team_company.prefs; defaults are the values shown in the design. */
const bool = z.boolean();
const str = (max = 120) => z.string().trim().max(max);

/** 250 KB of image is about 334k base64 characters; the Settings screen refuses larger files and so does the server. */
export const LOGO_MAX_CHARS = 340_000;
export const PREF_SCHEMAS = {
  branding: z.object({
    logo: z.string().max(LOGO_MAX_CHARS).regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/, "Logo must be a PNG, JPEG or WebP image").nullable(), template: z.enum(["classic", "modern", "simple", "photos"]),
    showPhotos: bool, showUpiQr: bool, showTerms: bool,
    invoicePaper: str(40), challanPaper: str(40), thermal: str(40), labelSize: str(40), footerNote: str(300),
  }),
  attributes: z.object({ details: z.array(str(40).min(1)).max(40) }),
  units: z.object({ trackRolls: bool, cutLength: bool }),
  taxes: z.object({ priceBasedFivePct: bool, showTaxSeparate: bool }),
  roles: z.object({ hidePurchasePrice: bool, discountCap: bool, approveOldEdits: bool }),
  language: z.object({ appLanguage: str(10), invoiceLanguage: str(40), itemNameAlso: str(40) }),
  printers: z.object({
    list: z.array(z.object({ name: str(60).min(1), useFor: str(60), paper: str(40) })).max(20),
    barcodeType: str(40), labelShow: str(60), perRow: z.number().int().min(1).max(6),
  }),
  einvoice: z.object({ portalUser: str(60), autoCreate: bool, ewayAbove50k: bool, printQr: bool }),
  whatsapp: z.object({
    number: str(30), sendOnConfirm: bool, remindBefore: bool, remindBeforeDays: z.number().int().min(1).max(30),
    remindOverdue: bool, overdueEveryDays: z.number().int().min(1).max(60), thankAfterPayment: bool,
  }),
  backup: z.object({ weeklyEmail: bool }),
} as const;
export type PrefSection = keyof typeof PREF_SCHEMAS;
export const PREF_SECTIONS = Object.keys(PREF_SCHEMAS) as PrefSection[];
export type Prefs = { [K in PrefSection]: z.infer<(typeof PREF_SCHEMAS)[K]> };

export const PREF_DEFAULTS: Prefs = {
  branding: {
    logo: null, template: "modern", showPhotos: false, showUpiQr: true, showTerms: true,
    invoicePaper: "A4", challanPaper: "A5 landscape", thermal: "3 inch", labelSize: "50 x 25 mm",
    footerNote: "Goods once sold will not be taken back. Subject to Surat jurisdiction.",
  },
  attributes: { details: ["GSM", "Weave", "Count", "Season", "Finish"] },
  units: { trackRolls: true, cutLength: true },
  taxes: { priceBasedFivePct: true, showTaxSeparate: true },
  roles: { hidePurchasePrice: true, discountCap: true, approveOldEdits: false },
  language: { appLanguage: "en", invoiceLanguage: "English", itemNameAlso: "ગુજરાતી" },
  printers: {
    list: [{ name: "TSC TE244 (USB)", useFor: "Barcode and QR labels", paper: "50 x 25 mm roll" }, { name: "HP LaserJet", useFor: "Invoices and challans", paper: "A4" }, { name: "Thermal 3 inch", useFor: "POS receipts", paper: "3 inch roll" }],
    barcodeType: "Code 128", labelShow: "Name, color, price", perRow: 1,
  },
  einvoice: { portalUser: "", autoCreate: false, ewayAbove50k: true, printQr: true },
  whatsapp: { number: "", sendOnConfirm: true, remindBefore: true, remindBeforeDays: 2, remindOverdue: true, overdueEveryDays: 7, thankAfterPayment: true },
  backup: { weeklyEmail: true },
};

/** Languages offered in Settings > Language (code, native name), in the design's order. */
export const APP_LANGUAGES = [["en", "English"], ["gu", "ગુજરાતી"], ["hi", "हिन्दी"], ["mr", "मराठी"], ["pa", "ਪੰਜਾਬੀ"], ["bn", "বাংলা"], ["or", "ଓଡ଼ିଆ"], ["te", "తెలుగు"], ["kn", "ಕನ್ನಡ"], ["ta", "தமிழ்"], ["ml", "മലയാളം"]] as const;

/** Settings > Roles and access matrix, as in the design. Columns map to the stored roles: godown keeper = staff, salesman = salesperson. */
export type Access = "Full" | "Own only" | "View" | "No access";
export const ROLE_MATRIX_ROLES = ["Owner", "Accountant", "Salesman", "Godown keeper"] as const;
export const ROLE_MATRIX: { area: string; access: [Access, Access, Access, Access] }[] = [
  { area: "Sales and invoices", access: ["Full", "Full", "Own only", "No access"] },
  { area: "Purchase and bills", access: ["Full", "Full", "No access", "View"] },
  { area: "Stock and products", access: ["Full", "View", "View", "Full"] },
  { area: "Parties and ledger", access: ["Full", "Full", "Own only", "No access"] },
  { area: "Payments and expenses", access: ["Full", "Full", "Own only", "No access"] },
  { area: "GST and reports", access: ["Full", "Full", "No access", "No access"] },
  { area: "Settings and users", access: ["Full", "No access", "No access", "No access"] },
];

export const UserInviteSchema = z.object({
  name: z.string().trim().min(1).max(80), email: z.string().trim().toLowerCase().email().max(254),
  phone: z.string().trim().max(30).default(""), role: z.enum(["manager", "salesperson", "accountant", "staff"]),
  godownId: z.string().uuid().nullable().optional(),
});
export interface TeamUser { id: string; kind: "member" | "invite"; name: string; email: string; phone: string; role: string; godown: string; lastSeen: string | null; status: "Active" | "Invited" }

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
