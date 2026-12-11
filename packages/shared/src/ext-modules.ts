import { z } from "zod";
import { EmailSchema, PasswordSchema } from "./auth";

/** GST filing views, e-invoice / e-way records, production, HR and CRM (design modules built on simple tenant tables). */
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
export const MonthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Use YYYY-MM");
const text = (n: number) => z.string().trim().max(n);
const name = z.string().trim().min(1, "Enter a name").max(120, "Keep the name under 120 letters");
const qty = z.number({ message: "Enter a number" }).min(0, "Cannot be below 0").max(99_999_999, "That is too large");
/** All fields optional and NO defaults, so a PATCH only changes what it names (zod's .partial() would still fill defaults and overwrite saved values). */
const patchOf = <T extends z.ZodRawShape>(s: z.ZodObject<T>): z.ZodType<Partial<z.output<z.ZodObject<T>>>> =>
  z.object(Object.fromEntries(Object.entries(s.shape).map(([k, v]) => [k, ((v instanceof z.ZodDefault ? v.removeDefault() : v) as z.ZodType).optional()]))) as never;

// ---- GST views (read-only, from confirmed GST-book documents) ----
export interface Gstr1Issue { ref: string; title: string; hint: string }
export interface Gstr1B2bRow { gstin: string; name: string; invoices: number; taxable: number; igst: number; cgst: number; sgst: number }
export interface Gstr1B2cRow { place: string; rate: number; invoices: number; taxable: number; igst: number; cgst: number; sgst: number }
export interface Gstr1NoteRow { number: string; date: string; party: string; gstin: string; against: string; taxable: number; igst: number; cgst: number; sgst: number; total: number }
export interface HsnRow { hsn: string; description: string; uqc: string; qty: number; taxable: number; rate: number; igst: number; cgst: number; sgst: number }
export interface Gstr1Docs { type: string; from: string; to: string; total: number; cancelled: number }
export interface Gstr1 {
  month: string; due: string; taxable: number; tax: number; igst: number; cgst: number; sgst: number; invoiceCount: number; /** distinct invoices in B2C (a multi-rate invoice sits on several rows) */ b2cInvoices?: number;
  issues: Gstr1Issue[]; b2b: Gstr1B2bRow[]; b2c: Gstr1B2cRow[]; creditNotes: Gstr1NoteRow[]; hsn: HsnRow[]; documents: Gstr1Docs[];
  invoices: { number: string; date: string; party: string; gstin: string; place: string; taxable: number; igst: number; cgst: number; sgst: number; total: number }[];
}
export interface Tax3 { igst: number; cgst: number; sgst: number }
export interface Gstr3bAmt extends Tax3 { taxable: number }
/** One ITC line of table 4: igst/cgst/sgst, zero when it does not apply. */
export interface Gstr3bItcRow extends Tax3 { ref: string; label: string }
export interface Gstr3b {
  month: string; due: string;
  outward: Gstr3bAmt;
  itc: Gstr3bAmt;
  /** Tax to pay in cash after setting input credit off against the liability (IGST credit first, then CGST, then SGST). */
  payable: Tax3 & { total: number };
  /** 3.1: (a) taxable, (b) zero rated, (c) nil rated or exempt, (d) inward on reverse charge, (e) non-GST. (a) + (c) = outward. */
  s31: { a: Gstr3bAmt; b: Gstr3bAmt; c: Gstr3bAmt; d: Gstr3bAmt; e: Gstr3bAmt };
  /** 3.2: supplies to unregistered buyers in another state, by place of supply. */
  s32: { place: string; code: string; taxable: number; igst: number }[];
  /** 4: ITC available (4A), reversed (4B), net (4C), ineligible (4D). */
  s4: { available: Gstr3bItcRow[]; reversed: Gstr3bItcRow[]; net: Gstr3bItcRow; ineligible: Gstr3bItcRow[] };
  /** 5: inward supplies that are exempt, nil rated or non-GST (kept at zero; not tracked). */
  s5: { label: string; inter: number; intra: number }[];
  /** 6.1: what is due, what input credit pays, what goes in cash, and the credit left over. */
  s61: { liability: Tax3; itcUsed: Tax3; cash: Tax3; carry: Tax3 };
}
export interface HsnSummary { month: string; rows: HsnRow[]; totals: { qty: number; taxable: number; igst: number; cgst: number; sgst: number } }

// ---- e-Invoice / e-Way bill (e-invoice: records only, no GSP connected. e-way: Part A is prepared here, the bill is made on the portal) ----
export const GSP_NOTE = "IRN, QR code and e-way bill numbers come from the GST portal through a GSP provider. No provider is connected yet, so these records are saved but not sent.";
export const EInvoiceRequestSchema = z.object({ docIds: z.array(z.string().uuid()).min(1).max(100) });
export interface EInvoiceRow { docId: string; number: string; date: string; party: string; gstin: string; total: number; status: "pending" | "queued" | "done" | "failed" | "cancelled"; irn: string }
export interface EInvoiceList { rows: EInvoiceRow[]; pending: number; doneThisMonth: number; failed: number; gspConnected: boolean }
export const EWAY_MODES = ["road", "rail", "air", "ship"] as const;
export const EWayBillSchema = z.object({
  docId: z.string().uuid(), mode: z.enum(EWAY_MODES).default("road"), transporterId: z.string().uuid().nullable().optional(),
  vehicleNo: text(20).default(""), distanceKm: z.number().int().min(0).max(4000).default(0), fromPlace: text(80).default(""), toPlace: text(80).default(""),
});
export interface EWayBillRow { id: string; billNo: string; docId: string; invoice: string; party: string; vehicleNo: string; validTill: string | null; status: "draft" | "active" | "done" | "cancelled"; transporter: string; mode: string; distanceKm: number; fromPlace: string; toPlace: string; total: number; madeOn: string }
export interface EWayBillList { rows: EWayBillRow[]; active: number; endingToday: number; madeThisMonth: number }
/** What the dialog needs to warn about missing data before Part A is saved. */
export interface EWayInvoiceOption { id: string; number: string; party: string; total: number; partyId: string; gstin: string; pincode: string; noHsn: number }
export const EWAY_NOTE = "Prepare Part A here, upload it on the e-way bill portal, then save the e-way bill number back.";
/** Saved after the bill is made on the portal. The portal gives a 12 digit number and a valid-till date. */
export const EWaySaveSchema = z.object({ billNo: z.string().trim().regex(/^\d{12}$/, "The e-way bill number has 12 digits"), validTill: date, vehicleNo: text(20).default("") });
/** The portal's bulk upload file (Part A). Vehicle fields are only present when a vehicle number is known. */
interface EWayPartAItem { productName: string; productDesc: string; hsnCode: number; quantity: number; qtyUnit: string; taxableAmount: number; cgstRate: number; sgstRate: number; igstRate: number; cessRate: number }
export interface EWayPartABill {
  userGstin: string; supplyType: "O"; subSupplyType: number; subSupplyDesc: string; docType: "INV"; docNo: string; docDate: string; transType: number;
  fromGstin: string; fromTrdName: string; fromAddr1: string; fromAddr2: string; fromPlace: string; fromPincode: number; actFromStateCode: number; fromStateCode: number;
  toGstin: string; toTrdName: string; toAddr1: string; toAddr2: string; toPlace: string; toPincode: number; actToStateCode: number; toStateCode: number;
  totalValue: number; cgstValue: number; sgstValue: number; igstValue: number; cessValue: number; cessNonAdvolValue: number; otherValue: number; totInvValue: number;
  transMode: number; transDistance: string; transporterName: string; transporterId: string; vehicleNo?: string; vehicleType?: "R"; itemList: EWayPartAItem[];
}
export interface EWayPartA { version: string; billLists: EWayPartABill[] }

// ---- Production ----
export const JobWorkSchema = z.object({ partyId: z.string().uuid(), workType: name.max(60), sentM: qty.positive(), receivedM: qty.default(0), dueDate: date.nullable().optional(), note: text(300).default(""), godownId: z.string().uuid().nullable().optional(), materialVariantId: z.string().uuid().nullable().optional(), outputVariantId: z.string().uuid().nullable().optional() });
/** One delivery back from the job worker: metres received now, wastage, finished pieces, leftover material returned and the job charge for this lot. */
export const JobWorkReceiveSchema = z.object({ receivedM: qty.default(0), wastageM: qty.default(0), pieces: z.number().int().min(0).max(1_000_000).default(0), returnedQty: z.number().int().min(0).max(1_000_000).default(0), jobCharge: qty.default(0) })
  .refine((v) => v.receivedM > 0 || v.wastageM > 0 || v.pieces > 0 || v.returnedQty > 0 || v.jobCharge > 0, { message: "Enter what was received" });
export const ProductionCancelSchema = z.object({ reason: z.string().trim().min(3, "Say why it is cancelled").max(300) });
export const JobWorkUpdateSchema = patchOf(JobWorkSchema);
export interface JobWorkRow { id: string; number: string; partyId: string; party: string; workType: string; sentM: number; receivedM: number; dueDate: string | null; note: string; status: "with_party" | "part" | "received" | "cancelled"; godownId: string | null; materialVariantId: string | null; outputVariantId: string | null; materialLabel: string; outputLabel: string; issuedQty: number; wastageM: number; jobCharge: number; cancelReason: string; piecesIn: number; date: string }
export const BomLineSchema = z.object({ component: name, qty: qty.positive(), unit: text(12).default("m"), rate: qty.default(0), variantId: z.string().uuid().nullable().optional() });
export const BomSchema = z.object({ name, outputQty: qty.positive().default(1), unit: text(12).default("pcs"), lines: z.array(BomLineSchema).max(60).default([]), note: text(300).default(""), active: z.boolean().default(true), outputVariantId: z.string().uuid().nullable().optional() });
export const BomUpdateSchema = patchOf(BomSchema);
export interface BomRow { id: string; name: string; outputQty: number; unit: string; lines: z.infer<typeof BomLineSchema>[]; note: string; active: boolean; cost: number; outputVariantId: string | null }
export const PLAN_STATUSES = ["planned", "in_progress", "done", "cancelled"] as const;
export const PlanSchema = z.object({ item: name, bomId: z.string().uuid().nullable().optional(), qty: qty.positive(), startDate: date.nullable().optional(), dueDate: date.nullable().optional(), status: z.enum(PLAN_STATUSES).default("planned"), note: text(300).default(""), godownId: z.string().uuid().nullable().optional(), outputVariantId: z.string().uuid().nullable().optional() });
export const PlanUpdateSchema = patchOf(PlanSchema);
export interface PlanRow { id: string; number: string; item: string; bomId: string | null; bom: string; qty: number; startDate: string | null; dueDate: string | null; status: (typeof PLAN_STATUSES)[number]; note: string; godownId: string | null; outputVariantId: string | null; stockPosted: boolean; cancelReason: string }

// ---- HR ----
export const EmployeeSchema = z.object({ name, role: text(60).default(""), place: text(80).default(""), phone: text(20).regex(/^(|[0-9+\- ()]{6,20})$/, "Enter a phone number with digits only").default(""), joinedOn: date.nullable().optional(), basic: qty.default(0), advance: qty.default(0), active: z.boolean().default(true) });
export const EmployeeUpdateSchema = patchOf(EmployeeSchema);
export interface EmployeeRow { loginEmail: string | null; hasPin: boolean; id: string; name: string; role: string; place: string; phone: string; joinedOn: string | null; basic: number; advance: number; active: boolean; today: "present" | "leave" | "absent" | "off" | "unmarked" }
export interface EmployeeList { rows: EmployeeRow[]; total: number; presentToday: number; onLeaveToday: number }
export const MARKS = ["P", "L", "W", "A"] as const;
export const AttendanceMarkSchema = z.object({ employeeId: z.string().uuid(), date, mark: z.enum(MARKS).nullable() });
export interface AttendanceGrid { month: string; days: number; employees: { id: string; name: string; marks: Record<string, string>; total: number }[] }
export const PUNCH_KINDS = ["in", "break_start", "break_end", "out"] as const;
export const PunchSchema = z.object({ kind: z.enum(PUNCH_KINDS) });
export const EmployeeLoginSchema = z.object({ email: EmailSchema, password: PasswordSchema });
export const PinSchema = z.object({ pin: z.string().regex(/^\d{4,6}$/, "PIN is 4 to 6 digits") });
/** The public attendance link: picks a name, PIN, a small selfie (data URL) and what they are doing. */
export const LinkPunchSchema = z.object({ employeeId: z.string().uuid(), pin: z.string().regex(/^\d{4,6}$/, "PIN is 4 to 6 digits").optional(), kind: z.enum(PUNCH_KINDS).optional(), photo: z.string().regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/, "Take a selfie first").max(150_000, "Photo is too large").optional() });
export interface PunchLinkInfo { key: string | null }
export interface PublicPunchPage { team: string; employees: { id: string; name: string; needsPin: boolean }[] }
export type DayStatus = "not_in" | "working" | "on_break" | "out" | "leave";
/** One day of an employee's punches: first in, last out, total break and the time actually worked (minutes). */
export interface DayLog { date: string; mark: string; inAt: string | null; outAt: string | null; breakMin: number; workedMin: number }
export interface MyDay { employee: { id: string; name: string }; date: string; status: DayStatus; since: string | null; events: { kind: string; t: string }[]; inAt: string | null; outAt: string | null; breakMin: number; workedMin: number; month: { daysPresent: number; workedMin: number; rows: DayLog[] } }
export interface TodayRow { id: string; name: string; mark: string; status: DayStatus; inAt: string | null; outAt: string | null; breakMin: number; workedMin: number; hasLogin: boolean }
export interface PunchPhoto { kind: string; t: string; photo: string | null }
export interface EmployeeLog { employee: { id: string; name: string; loginEmail: string | null; hasPin: boolean }; month: string; daysPresent: number; workedMin: number; rows: DayLog[] }
export const LEAVE_TYPES = ["casual", "sick", "earned", "unpaid"] as const;
export const MyLeaveSchema = z.object({ type: z.enum(LEAVE_TYPES).default("casual"), fromDate: date, toDate: date, reason: text(200).default("") }).refine((v) => v.toDate >= v.fromDate, { message: "End date is before the start date", path: ["toDate"] });
export const LeaveSchema = z.object({ employeeId: z.string().uuid(), type: z.enum(LEAVE_TYPES).default("casual"), fromDate: date, toDate: date, reason: text(200).default("") }).refine((v) => v.toDate >= v.fromDate, { message: "End date is before the start date", path: ["toDate"] });
export interface LeaveRow { id: string; employeeId: string; name: string; type: string; fromDate: string; toDate: string; days: number; reason: string; status: "pending" | "approved" | "rejected" | "cancelled" }
export const PayrollRunSchema = z.object({ month: MonthSchema });
export interface PayrollRow { id: string; employeeId: string; name: string; basic: number; daysPaid: number; earned: number; advance: number; netPay: number; paidOn: string | null; accountName: string | null }
export const PayrollPaySchema = z.object({ month: MonthSchema, accountId: z.string().uuid(), date: date.optional(), employeeIds: z.array(z.string().uuid()).max(500).optional() });
export const PayrollUndoSchema = z.object({ month: MonthSchema, employeeId: z.string().uuid() });
export interface PayrollView { month: string; rows: PayrollRow[]; total: number; basic: number; advance: number; toPay: number }

// ---- CRM ----
export const LEAD_STAGES = ["new", "contacted", "quote", "won", "lost"] as const;
export const LeadSchema = z.object({ name, phone: text(20).default(""), source: text(60).default(""), interest: text(120).default(""), stage: z.enum(LEAD_STAGES).default("new"), ownerName: text(60).default(""), note: text(300).default("") });
export const LeadUpdateSchema = patchOf(LeadSchema);
export interface LeadRow { id: string; name: string; phone: string; source: string; interest: string; stage: (typeof LEAD_STAGES)[number]; ownerName: string; note: string; createdAt: string }
export const FollowupSchema = z.object({ partyName: name, leadId: z.string().uuid().nullable().optional(), dueAt: z.string().min(10).max(40), about: text(200).default(""), ownerName: text(60).default(""), kind: z.enum(["call", "reminder"]).default("call") });
export const FollowupUpdateSchema = patchOf(FollowupSchema.extend({ done: z.boolean() }));
export interface FollowupRow { id: string; partyName: string; leadId: string | null; dueAt: string; about: string; ownerName: string; kind: "call" | "reminder"; done: boolean }
