import { EmployeeBankSchema, type EmployeeBank } from "./salary";
import { z } from "zod";
import { qtyNum } from "./qty";
import { EmailSchema, PasswordSchema } from "./auth";
import { RoleChoiceSchema } from "./teams";
import { PunchAtSchema, type PunchPlace, type PunchSpot } from "./work-places";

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
export interface Gstr1Issue { ref: string; title: string; hint: string; /** where the Fix button goes; the HSN and customer fixes are chosen by the page when this is empty */ href?: string }
export interface Gstr1B2bRow { gstin: string; name: string; invoices: number; taxable: number; igst: number; cgst: number; sgst: number }
/** Inter-state sale to an unregistered buyer above Rs 2.5 lakh: reported invoice by invoice (GSTR-1 table 5). */
export interface Gstr1B2clRow { number: string; date: string; party: string; place: string; taxable: number; igst: number; total: number }
/** `head` says whether the row is inter-state (IGST) or same-state (CGST + SGST): the two are never mixed in one row. */
export interface Gstr1B2cRow { place: string; head: "inter" | "intra"; rate: number; invoices: number; taxable: number; igst: number; cgst: number; sgst: number }
export interface Gstr1NoteRow { number: string; date: string; party: string; gstin: string; against: string; taxable: number; igst: number; cgst: number; sgst: number; total: number }
export interface HsnRow { hsn: string; description: string; uqc: string; qty: number; taxable: number; rate: number; igst: number; cgst: number; sgst: number; /** GST cess. */ cess: number }
/** One row per number series: `from` and `to` are the lowest and highest NUMBER used (not date order). */
export interface Gstr1Docs { type: string; series: string; from: string; to: string; total: number; cancelled: number }
export interface Gstr1 {
  month: string; due: string; taxable: number; tax: number; igst: number; cgst: number; sgst: number; invoiceCount: number; /** distinct invoices in B2C (a multi-rate invoice sits on several rows) */ b2cInvoices?: number;
  issues: Gstr1Issue[]; b2b: Gstr1B2bRow[]; b2cl: Gstr1B2clRow[]; b2c: Gstr1B2cRow[]; creditNotes: Gstr1NoteRow[]; hsn: HsnRow[]; documents: Gstr1Docs[];
  /** Money received in the month that is not set against any invoice (Table 11: advances). */ advances?: { number: string; date: string; party: string; amount: number }[];
  invoices: { number: string; date: string; party: string; gstin: string; place: string; taxable: number; igst: number; cgst: number; sgst: number; total: number }[];
}
export interface Tax3 { igst: number; cgst: number; sgst: number }
export interface Gstr3bAmt extends Tax3 { taxable: number }
/** One ITC line of table 4: igst/cgst/sgst, zero when it does not apply. */
export interface Gstr3bItcRow extends Tax3 { ref: string; label: string }
/** Input tax credit reversed (rule 42/43 or section 17(5)), entered by hand and shown in 4B of GSTR-3B. */
export const ItcReversalSchema = z.object({
  revDate: date, rule: z.enum(["17_5", "42", "43", "other"]), reason: z.string().trim().max(200).default(""),
  igst: qtyNum(0).default(0), cgst: qtyNum(0).default(0), sgst: qtyNum(0).default(0),
}).refine((v) => v.igst + v.cgst + v.sgst > 0, { message: "Enter the tax reversed" });
export interface ItcReversal { id: string; revDate: string; rule: "17_5" | "42" | "43" | "other"; reason: string; igst: number; cgst: number; sgst: number }

export interface Gstr3b {
  month: string; due: string;
  /** ITC reversed this month (listed so each can be removed). */
  reversals: ItcReversal[];
  outward: Gstr3bAmt;
  /** Input credit you can take: bills and debit notes of vendors who have a GSTIN. */
  itc: Gstr3bAmt;
  /** Bills and debit notes of vendors with no GSTIN: tax on them is not claimable and is left out of `itc`. */
  itcBlocked: Tax3 & { bills: number; numbers: string[] };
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
export const GSP_NOTE = "Manual upload: this app is not connected to the GST portal. Download the e-invoice JSON, upload it on the e-invoice portal, then type the IRN, acknowledgement number and date the portal gives.";
/** The ids of invoices to put in one e-invoice JSON file. */
export const EInvoiceRequestSchema = z.object({ docIds: z.array(z.string().uuid()).min(1).max(100) });
/** "Mark as generated": what the portal gave back. The IRN is 64 hex characters. */
export const EInvoiceDoneSchema = z.object({ irn: z.string().trim().regex(/^[0-9a-fA-F]{64}$/, "The IRN has 64 letters and digits"), ackNo: z.string().trim().regex(/^\d{1,20}$/, "The acknowledgement number is digits only"), ackDate: date, /** The signed QR text from the portal file (the SignedQRCode value); printed as the QR on the invoice. */ signedQr: z.string().trim().max(5000).optional() })
  .refine((v) => v.ackDate <= new Date(Date.now() + 86_400_000).toISOString().slice(0, 10), { message: "The acknowledgement date cannot be in the future", path: ["ackDate"] });
export const EInvoiceCancelSchema = z.object({ reason: text(100).default("") });
export interface EInvoiceRow { docId: string; number: string; date: string; party: string; gstin: string; total: number; status: "pending" | "done" | "cancelled"; irn: string; ackNo: string; ackDate: string | null }
export interface EInvoiceList { rows: EInvoiceRow[]; pending: number; doneThisMonth: number; gspConnected: false }
export const EWAY_MODES = ["road", "rail", "air", "ship"] as const;
/** The portal's transMode codes (Odoo l10n_in_ewaybill: mode 1 road, 2 rail, 3 air, 4 ship). */
export const EWAY_TRANS_CODE: Record<(typeof EWAY_MODES)[number], number> = { road: 1, rail: 2, air: 3, ship: 4 };
export const EWAY_DOC_TYPES = { INV: "Tax invoice", BIL: "Bill of supply" } as const;
export const EWAY_SUB_TYPES = { 1: "Supply", 3: "Export", 9: "SKD/CKD/Lots" } as const;
export const EWAY_CANCEL_REASONS = { 1: "Duplicate", 2: "Data entry mistake", 3: "Order cancelled", 4: "Others" } as const;
/** The label of the transporter document changes with the mode (Odoo form: RR No, Airway Bill, Bill of lading No). */
export const EWAY_DOC_LABEL: Record<(typeof EWAY_MODES)[number], string> = { road: "Transporter doc no (LR no)", rail: "RR no", air: "Airway bill", ship: "Bill of lading no" };
export const EWAY_STAGES = { draft: "Pending", active: "Generated", done: "Generated", cancelled: "Cancelled" } as const;
/** Ship from / ship to. Empty (null on the bill) means the bill-from / bill-to address is used. */
export const EWayAddrSchema = z.object({ address: text(240).default(""), place: text(50).default(""), pincode: text(6).default(""), state: text(2).default("") });
export type EWayAddr = z.infer<typeof EWayAddrSchema>;
/** One e-way bill per invoice: it is made pending from the invoice and everything else is filled on its form. */
export const EWayBillSchema = z.object({ docId: z.string().uuid() });
/** Indian vehicle number: GJ05AB1234 (state, 1-2 digit RTO, 0-3 series letters, 4 digits) or a Bharat series number 22BH1234AB. Spaces and dashes are ignored. */
export const normVehicleNo = (v: string) => v.replace(/[\s-]/g, "").toUpperCase();
export const vehicleNoProblem = (raw: string): string | null => {
  const v = normVehicleNo(raw);
  if (!v) return null;
  return /^[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{4}$/.test(v) || /^\d{2}BH\d{4}[A-Z]{1,2}$/.test(v) ? null : "Enter the vehicle number like GJ05AB1234.";
};
const vehicleNo = text(20).refine((v) => !vehicleNoProblem(v), { message: "Enter the vehicle number like GJ05AB1234." });
/** The portal's rule: a bill is valid for 1 day per 200 km (20 km for an over-dimensional vehicle), at least 1 day. With no distance the portal works it out, so allow up to 30 days. */
export const ewayMaxDays = (distanceKm: number, vehicleType: "R" | "O" = "R") => (distanceKm > 0 ? Math.max(1, Math.ceil(distanceKm / (vehicleType === "O" ? 20 : 200))) : 30);
export const EWayUpdateSchema = z.object({
  docType: z.enum(["INV", "BIL"]), subType: z.union([z.literal(1), z.literal(3), z.literal(9)]), shipFrom: EWayAddrSchema.nullable(), shipTo: EWayAddrSchema.nullable(),
  transporterId: z.string().uuid().nullable(), mode: z.enum(EWAY_MODES), vehicleType: z.enum(["R", "O"]), vehicleNo, distanceKm: z.number().int().min(0).max(4000),
  transDocNo: text(30), transDocDate: date.nullable(),
}).partial();
/** "Mark as generated": the number, date and validity the portal gave. */
export const EWaySaveSchema = z.object({ billNo: z.string().trim().regex(/^\d{12}$/, "The e-way bill number has 12 digits"), ewayDate: date, validTill: date })
  .refine((v) => v.validTill >= v.ewayDate, { message: "Valid upto cannot be before the e-way bill date", path: ["validTill"] });
export const EWAY_PARTB_REASONS = { 1: "Breakdown", 2: "Transhipment", 3: "Others", 4: "First time" } as const;
export const EWAY_EXTEND_REASONS = { 1: "Natural calamity", 2: "Law and order", 3: "Transhipment", 4: "Accident", 5: "Others" } as const;
/** Part B after the bill is generated: a new vehicle (or the first one). */
export const EWayPartBSchema = z.object({ vehicleNo: vehicleNo.refine((v) => !!v, { message: "Enter the vehicle number like GJ05AB1234." }), reason: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]), remarks: text(100).default("") });
/** Extend validity: the new valid-upto date the portal gave, the distance still to go, and where the goods are now. */
export const EWayExtendSchema = z.object({ validTill: date, remainingKm: z.number().int().min(1).max(4000), fromPlace: text(50).min(1, "Say where the goods are now"), reason: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]), remarks: text(100).default("") });
export interface EWayEvent { id: string; kind: "part_b" | "extend"; at: string; vehicleNo: string; reason: number; remarks: string; fromPlace: string; distanceKm: number; validTill: string | null }
export const EWayCancelSchema = z.object({ reason: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]), remarks: text(100).default("") });
export interface EWayBillRow { id: string; billNo: string; docId: string; invoice: string; partyId: string; party: string; vehicleNo: string; validTill: string | null; status: "draft" | "active" | "done" | "cancelled"; transporter: string; mode: string; distanceKm: number; fromPlace: string; toPlace: string; total: number; madeOn: string }
export interface EWayBillList { rows: EWayBillRow[]; active: number; endingToday: number; madeThisMonth: number }
export const EWAY_NOTE = "Download the content JSON here, upload it on the e-way bill portal, then mark the bill as generated with the number the portal gives.";
/** The portal's bulk upload file (Part A + Part B). Part B keys are only present when they have a value, like Odoo's transportation payload. */
interface EWayPartAItem { productName: string; productDesc: string; hsnCode: number; quantity: number; qtyUnit: string; taxableAmount: number; cgstRate: number; sgstRate: number; igstRate: number; cessRate: number }
export interface EWayPartABill {
  userGstin: string; supplyType: "O"; subSupplyType: number; subSupplyDesc: string; docType: "INV" | "BIL"; docNo: string; docDate: string; transType: number;
  fromGstin: string; fromTrdName: string; fromAddr1: string; fromAddr2: string; fromPlace: string; fromPincode: number; actFromStateCode: number; fromStateCode: number;
  toGstin: string; toTrdName: string; toAddr1: string; toAddr2: string; toPlace: string; toPincode: number; actToStateCode: number; toStateCode: number;
  totalValue: number; cgstValue: number; sgstValue: number; igstValue: number; cessValue: number; cessNonAdvolValue: number; otherValue: number; totInvValue: number;
  transMode: number; transDistance: string; transporterName?: string; transporterId?: string; transDocNo?: string; transDocDate?: string; vehicleNo?: string; vehicleType?: "R" | "O"; itemList: EWayPartAItem[];
}
export interface EWayPartA { version: string; billLists: EWayPartABill[] }
export interface EWayParty { name: string; gstin: string; address: string; place: string; pincode: string; state: string }
/** A problem that blocks Generate and Download (Odoo's _check_configuration); href points to where it is fixed. */
export interface EWayIssue { t: string; href?: string }
export interface EWayBillDetail {
  /** LR number and the bales count and freight terms typed on the invoice dispatch details. */
  lrNo: string; bales: number; freightTerms: string;
  id: string; status: EWayBillRow["status"]; billNo: string; ewayDate: string | null; validTill: string | null;
  docId: string; invoice: string; invoiceDate: string; total: number; partyId: string; party: string;
  docType: "INV" | "BIL"; subType: 1 | 3 | 9; billFrom: EWayParty; billTo: EWayParty; shipFrom: EWayAddr; shipTo: EWayAddr; shipFromSet: boolean; shipToSet: boolean;
  transporterId: string | null; transporter: string; transporterGstin: string; mode: (typeof EWAY_MODES)[number]; vehicleType: "R" | "O"; vehicleNo: string; distanceKm: number; transDocNo: string; transDocDate: string | null;
  cancelReason: number | null; cancelRemarks: string; issues: EWayIssue[]; partA: EWayPartABill; history: EWayEvent[]; fromPlace: string;
}

/** One row of the ITC-04 style report: goods sent to a job worker, what came back, what is still with them. */
export interface Itc04Row { id: string; number: string; date: string; party: string; gstin: string; workType: string; hsn: string; unit: string; sent: number; received: number; returned: number; wastage: number; balance: number; overYear: boolean; charge: number; gst: number; tds: number }

// ---- Production ----
/** Another item sent on the same job work challan (the main item is the job itself). */
export const JobExtraItemSchema = z.object({ item: text(80), hsn: z.string().trim().max(8).default(""), qty: qty.positive(), unit: text(12).default("pcs"), rate: z.number().min(0).max(10_000_000).default(0) });
export interface JobExtraItem { item: string; hsn: string; qty: number; unit: string; rate: number }
export const JobExtraMaterialSchema = z.object({ variantId: z.string().uuid(), qty: qty.positive() });
export const JobWorkSchema = z.object({ extraMaterials: z.array(JobExtraMaterialSchema).max(30).optional(), partyId: z.string().uuid(), workType: name.max(60), extraItems: z.array(JobExtraItemSchema).max(30).optional(), sentM: qty.positive(), receivedM: qty.default(0), dueDate: date.nullable().optional(), note: text(300).default(""), godownId: z.string().uuid().nullable().optional(), materialVariantId: z.string().uuid().nullable().optional(), outputVariantId: z.string().uuid().nullable().optional(), vehicleNo: text(20).default("") });
/** One delivery back from the job worker: metres received now, wastage, finished pieces, leftover material returned and the job charge for this lot. */
export const JobWorkReceiveSchema = z.object({ receivedM: qty.default(0), wastageM: qty.default(0), pieces: qtyNum(0).default(0), returnedQty: qtyNum(0).default(0), jobCharge: qty.default(0), /** SAC of the service (9988 is manufacturing services on goods owned by others), GST on the charge (5% for textile job work, 12% others) and TDS under 194C (1% individual, 2% company). */ sac: z.string().trim().regex(/^\d{4,8}$/, "SAC is 4 to 8 digits").default("9988"), gstPct: z.number().min(0).max(40).default(0), tdsPct: z.number().min(0).max(30).default(0) })
  .refine((v) => v.receivedM > 0 || v.wastageM > 0 || v.pieces > 0 || v.returnedQty > 0 || v.jobCharge > 0, { message: "Enter what was received" });
export const ProductionCancelSchema = z.object({ reason: z.string().trim().min(3, "Say why it is cancelled").max(300) });
export const JobWorkUpdateSchema = patchOf(JobWorkSchema);
export interface JobWorkRow { purchaseOrders: { id: string; number: string; status: string }[]; /** Other materials sent on the same job (the main one is materialVariantId). */ extraMaterials: { variantId: string; label: string; qty: number; unit: string }[]; id: string; number: string; partyId: string; party: string; workType: string; sentM: number; receivedM: number; dueDate: string | null; note: string; status: "with_party" | "part" | "received" | "cancelled"; godownId: string | null; materialVariantId: string | null; outputVariantId: string | null; materialLabel: string; /** Short unit of the material sent ("m", "kg", "pcs"). */ materialUnit: string; outputLabel: string; issuedQty: number; wastageM: number; jobCharge: number; cancelReason: string; piecesIn: number; date: string; /** Short unit of the finished item. */ outputUnit: string; /** Leftover material already given back. */ returnedQty: number; /** Still with the worker: sent less received, wastage and returned. Negative when more came back than went out. */ balanceM: number; vehicleNo: string; hsn: string; /** Approximate value of the material sent, at cost. */ value: number; /** The job work challan number from the Challan series (CH-). */ challanNo: string; /** Further items on the same challan. */ extraItems: JobExtraItem[]; /** The production order this is a step of; its goods are counted there, so this job moves no stock. */ planId: string | null; planNumber: string; /** Agreed rate for one unit, to fill in the charge. */ rate: number }
export const BomLineSchema = z.object({ component: name, qty: qty.positive(), unit: text(12).default("m"), rate: qty.default(0), variantId: z.string().uuid().nullable().optional(), /** The step (1, 2…) of the bill this component is used in. */ step: z.number().int().min(1).max(20).nullable().optional() });
/** A photo or PDF on a step; the file itself is an attachment of kind "step". */
export interface StepFile { id: string; name: string; mime: string }
/** Who does a step and what they must know. */
export const StepDetailSchema = z.object({ /** Only this person may do it; empty: the people of the section. */ employeeId: z.string().uuid().nullable().optional(), instructions: text(1000).default(""), files: z.array(z.object({ id: z.string().uuid(), name: z.string().max(120), mime: z.string().max(60) })).max(5).default([]),
  /** Done by an outside party (job work), not by the people here; who usually does it, and their rate for one unit. */ outside: z.boolean().default(false), jobPartyId: z.string().uuid().nullable().optional(), jobRate: qty.default(0) });
/** Send a step to the job worker. Without a quantity, everything not sent yet goes. */
export const StepSendSchema = z.object({ partyId: z.string().uuid("Choose the party"), qty: qty.positive().optional(), rate: qty.optional(), dueDate: date.nullable().optional(), vehicleNo: text(20).default(""), note: text(300).default("") });
/** One lot of a step that went to an outside party. `left`: still with them. */
export interface StepJob { id: string; number: string; partyId: string; party: string; sent: number; good: number; rejected: number; left: number; dueDate: string | null; charge: number; /** Something was entered as come back (or charged), so Undo takes that back first. */ entries: number }
export const StepDetailUpdateSchema = patchOf(StepDetailSchema);
export const BomStepSchema = StepDetailSchema.extend({ name, workCenterId: z.string().uuid().nullable().optional(), /** Minutes for the quantity the bill or order is written for, only a guide. */ minutes: qty.default(0) });
export const WorkCenterSchema = z.object({ name, note: text(200).default(""), archived: z.boolean().default(false) });
export const WorkCenterUpdateSchema = patchOf(WorkCenterSchema);
export interface StepPerson { id: string; name: string; hasPin: boolean }
export interface ShopPerson extends StepPerson { workCenterId: string | null; /** From today's attendance; "unknown" when nobody's attendance is kept today. */ today: "here" | "leave" | "absent" | "left" | "not_in" | "unknown" }
/** Who may do a step: the people of its section, or everyone when the section has nobody. */
export interface StepPeople { section: string; people: StepPerson[]; /** The employee of this login, when they may do it. */ me: string | null }
export interface WorkCenterRow { id: string; name: string; note: string; archived: boolean; people: number; /** Who works here; when it is empty, anyone with a PIN may do its steps. */ staff: StepPerson[] }
/** A step of a work order: what is done, where, and how far it is. */
export interface WorkOrderRow { id: string; planId: string; planNumber: string; planStatus: string; item: string; qty: number; unit: string; orderNumber: string; customer: string; dueDate: string | null; seq: number; steps: number; name: string; workCenterId: string | null; workCenter: string; minutes: number; /** What this step uses, for the quantity of the order. */ uses: { name: string; qty: number; unit: string }[]; /** Pieces that reach this step: the good ones of the step before. */ inQty: number; doneQty: number | null; rejectQty: number; note: string; /** Seconds worked so far, without the running stretch. */ workedSec: number; /** Set while the clock runs; null when paused. */ runningSince: string | null; /** Material that is not enough in stock (only before the order starts). */ short: string[]; status: "waiting" | "ready" | "in_progress" | "done"; startedAt: string | null; doneAt: string | null; doneBy: string; /** Who is doing it, or did it. */ workerId: string | null; worker: string; /** Who it is given to, before anyone starts. */ assignedId: string | null; assigned: string; instructions: string; files: StepFile[]; /** The instruction changed after the work began and the worker has not read it yet. */ unread: boolean; /** Done by an outside party. */ outside: boolean; jobPartyId: string | null; jobParty: string; jobRate: number; /** What was sent out for this step, oldest first. */ jobs: StepJob[] }
/** A step as a worker sees it on their own page: nothing about the customer, the sales order or prices. */
export type FloorStep = Pick<WorkOrderRow, "id" | "planNumber" | "item" | "unit" | "dueDate" | "seq" | "steps" | "name" | "workCenter" | "minutes" | "uses" | "inQty" | "doneQty" | "rejectQty" | "workedSec" | "runningSince" | "short" | "status" | "doneAt" | "workerId" | "worker" | "instructions" | "files" | "unread">;
export interface FloorPage { team: string; people: { id: string; name: string }[] }
export interface FloorLinkInfo { key: string | null }
export interface ShopFloor { centers: WorkCenterRow[]; /** The work center of this login, when the person is a worker of one: they see only that one. */ mine: string | null; orders: WorkOrderRow[]; /** Open production orders with no steps: no worker can see them until steps are added. */ noSteps: { id: string; number: string; item: string; qty: number; unit: string; dueDate: string | null; started: boolean }[]; /** People doing a step now although today's attendance says they are not here. */ away: { id: string; today: ShopPerson["today"] }[] }
export const BomSchema = z.object({ operations: z.array(BomStepSchema).max(20).default([]), makeBy: z.enum(["inhouse", "jobwork"]).default("inhouse"), jobPartyId: z.string().uuid().nullable().optional(), workType: text(60).default(""), name, outputQty: qty.positive().default(1), unit: text(12).default("pcs"), lines: z.array(BomLineSchema).max(60).default([]), note: text(300).default(""), active: z.boolean().default(true), outputVariantId: z.string().uuid().nullable().optional() });
export const BomUpdateSchema = patchOf(BomSchema);
export interface BomRow { operations: { name: string; workCenterId?: string | null; minutes: number; employeeId?: string | null; instructions?: string; files?: StepFile[]; outside?: boolean; jobPartyId?: string | null; /** Name of that party. */ jobParty?: string; jobRate?: number }[]; makeBy: "inhouse" | "jobwork"; jobPartyId: string | null; jobParty: string; workType: string; id: string; name: string; outputQty: number; unit: string; lines: z.infer<typeof BomLineSchema>[]; note: string; active: boolean; cost: number; outputVariantId: string | null }
export const PLAN_STATUSES = ["planned", "in_progress", "done", "cancelled"] as const;
export const PlanSchema = z.object({ item: name, bomId: z.string().uuid().nullable().optional(), qty: qty.positive(), startDate: date.nullable().optional(), dueDate: date.nullable().optional(), status: z.enum(PLAN_STATUSES).default("planned"), note: text(300).default(""), godownId: z.string().uuid().nullable().optional(), outputVariantId: z.string().uuid().nullable().optional(), /** The sales order this is being made for. */ salesOrderId: z.string().uuid().nullable().optional(),
  /** What this order uses, for its whole quantity. Left out: copied from the bill of materials. */ lines: z.array(BomLineSchema).max(60).optional(), /** Its steps. Left out: copied from the bill of materials. */ operations: z.array(BomStepSchema).max(20).optional() });
/** `saveBom` keeps the materials and steps typed on the order as the product's bill of materials, for next time. */
export const PlanCreateSchema = PlanSchema.extend({ saveBom: z.boolean().default(false) });
export const PlanUpdateSchema = patchOf(PlanSchema.extend({ /** Good pieces that came out, when fewer than ordered. Given with status "done"; 0 when all were spoiled. */ madeQty: qty.optional() }));
/** Every action on a step names the person and is proved by their PIN. */
export const StepPinSchema = z.object({ employeeId: z.string().uuid("Choose who is doing it"), pin: z.string().max(10).default("") });
/** On the workers' own page the PIN is entered once; the pass it gives stands for it afterwards. */
export const FloorPassSchema = z.object({ employeeId: z.string().uuid("Choose your name"), pass: z.string().min(1).max(200) });
export const ShopOpenSchema = z.object({ employeeId: z.string().uuid("Choose your name"), pin: z.string().max(10) });
export interface ShopPass { id: string; name: string; pass: string }
/** Said when that pass is no longer good: the page then asks for the PIN again. */
export const SHOP_PASS_OVER = "Enter your PIN again";
export const StepDoneSchema = StepPinSchema.extend({ /** Good pieces, 0 when all were spoiled; left out: everything that came in. */ goodQty: qty.optional(), note: text(300).default("") });
export const FloorDoneSchema = FloorPassSchema.extend({ goodQty: qty.optional(), note: text(300).default("") });
/** A product that is out or low and has a bill of materials: what to make, and whether the materials are there. */
export interface PlanSuggestion { bomId: string; bomName: string; variantId: string; item: string; unit: string; onHand: number; alertBelow: number; openQty: number; reason: "out" | "low"; batchQty: number; suggestQty: number; canMake: number | null; components: { name: string; need: number; have: number; short: boolean }[] }
/** One production order with its materials: what each component needs for this quantity and what stock has. */
export interface PlanDetail { /** The steps of this order (cutting, stitching…), in order. */ steps: WorkOrderRow[]; /** Purchase orders made by themselves for the short materials. */ purchaseOrders: { id: string; number: string; status: string; party: string }[]; /** Short materials that could not be ordered because the product has no vendor. */ noVendor: string[]; plan: PlanRow; unit: string; makesPer: number; started: boolean; godown: string; /** The materials as written on the order, to change them. */ lines: z.infer<typeof BomLineSchema>[]; components: { name: string; unit: string; need: number; have: number | null; short: boolean }[]; canMake: number | null }
export interface PlanRow { id: string; number: string; item: string; bomId: string | null; bom: string; qty: number; startDate: string | null; dueDate: string | null; status: (typeof PLAN_STATUSES)[number]; note: string; godownId: string | null; outputVariantId: string | null; stockPosted: boolean; cancelReason: string; salesOrderId: string | null; orderNumber: string; customer: string; /** The step being done now, like "Stitching, doing". */ step: string; /** Good pieces that came out, when fewer than ordered. */ madeQty: number | null }
/** A sales order's items against stock: what is short and what is already being made for it. */
export interface OrderStock { number: string; /** Every production order made for this sales order, also after the goods were invoiced. */ productionPlans: { id: string; number: string; status: string; qty: number; item: string }[]; /** Purchase orders made for the materials of this order's production. */ purchaseOrders: { id: string; number: string; status: string; party: string }[]; lines: { variantId: string; label: string; pending: number; inStock: number; short: number; inProduction: number; toMake: number; hasBom: boolean; plans: { id: string; number: string; status: string; qty: number; /** The open step; an order with steps is done on the shop floor. */ step: string }[] }[] }

// ---- HR ----
export const EmployeeSchema = z.object({ ...EmployeeBankSchema.shape, name, role: text(60).default(""), place: text(80).default(""), phone: text(20).regex(/^(|[0-9+\- ()]{6,20})$/, "Enter a phone number with digits only").default(""), joinedOn: date.nullable().optional(), basic: qty.default(0), advance: qty.default(0), breakMin: z.number().int().min(0).max(480).default(0), shiftHours: z.number().min(0).max(24).default(0), /** Weekday that is a paid day off for this person: 0 Sunday to 6 Saturday. */ weeklyOff: z.number().int().min(0).max(6).nullable().optional(), active: z.boolean().default(true), /** The work center this person works in: they see only its work orders on the shop floor. */ workCenterId: z.string().uuid().nullable().optional(), /** Where they may punch in: this place, or anywhere; with neither, what their role says. */ workPlaceId: z.string().uuid().nullable().optional(), punchAnywhere: z.boolean().optional(), /** Last working day of someone who left, and why. */ leftOn: date.nullable().optional(), leftReason: text(200).optional() });
/** `role` is what the login may open (Employee, only their own attendance, when left out). */
export const EmployeeLoginSchema = z.object({ email: EmailSchema, password: PasswordSchema, role: RoleChoiceSchema.optional() });
/** A new employee can be given their login in the same step. */
export const EmployeeCreateSchema = EmployeeSchema.extend({ login: EmployeeLoginSchema.optional() });
export const EmployeeUpdateSchema = patchOf(EmployeeSchema);
export interface EmployeeRow extends Partial<EmployeeBank> { workPlaceId?: string | null; punchAnywhere?: boolean; workCenterId: string | null; workCenter: string; loginEmail: string | null; /** The person's account in the team, and the role it has there (null without a login). */ userId: string | null; /** A ready-made role, or the id of one the company made (then accessName is its name). */ access: string | null; accessName: string | null; hasPin: boolean; id: string; name: string; role: string; place: string; phone: string; joinedOn: string | null; basic: number; advance: number; breakMin: number; shiftHours: number; weeklyOff?: number | null; active: boolean; leftOn: string | null; leftReason: string; today: "present" | "leave" | "absent" | "off" | "unmarked" }
export interface EmployeeList { rows: EmployeeRow[]; total: number; presentToday: number; onLeaveToday: number }
/** P present, L leave, W weekly off, A absent, H half day (half a paid day). */
export const MARKS = ["P", "L", "W", "A", "H"] as const;
export const AttendanceMarkSchema = z.object({ employeeId: z.string().uuid(), date, mark: z.enum(MARKS).nullable() });
export interface AttendanceGrid { month: string; days: number; employees: { id: string; name: string; marks: Record<string, string>; total: number }[] }
export const PUNCH_KINDS = ["in", "break_start", "break_end", "out"] as const;
export const PunchSchema = z.object({ kind: z.enum(PUNCH_KINDS), at: PunchAtSchema.optional() });

export const PinSchema = z.object({ pin: z.string().regex(/^\d{4,6}$/, "PIN is 4 to 6 digits") });
/** The public attendance link: picks a name, PIN, a small selfie (data URL) and what they are doing. */
export const LinkPunchSchema = z.object({ employeeId: z.string().uuid(), pin: z.string().regex(/^\d{4,6}$/, "PIN is 4 to 6 digits").optional(), kind: z.enum(PUNCH_KINDS).optional(), at: PunchAtSchema.optional(), photo: z.string().regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/, "Take a selfie first").max(150_000, "Photo is too large").optional() });
/** The shop link can end on a day: `days` from now, or never (null). */
export const PunchLinkSchema = z.object({ days: z.number().int().min(1).max(365).nullable().default(null) });
/** The public page first asks for a phone number; only then is the name shown, and the PIN is asked for that person. */
export const PunchFindSchema = z.object({ phone: z.string().trim().max(20) });
export interface PunchLinkInfo { key: string | null; expiresAt: string | null }
export interface PublicPunchPage { team: string }
export interface PunchFound { id: string; name: string }
export type DayStatus = "not_in" | "working" | "on_break" | "out" | "leave";
/** One day of an employee's punches: first in, last out, total break and the time actually worked (minutes). */
export interface DayLog { inSpot?: PunchSpot | null; outSpot?: PunchSpot | null; date: string; mark: string; inAt: string | null; outAt: string | null; breakMin: number; workedMin: number }
/** What /me/attendance returns for a login with no employee record (the owner): a plain answer, not an error. */
export interface NoEmployee { linked: false }
export interface MyDay { /** They must be at one of these to punch in; empty = anywhere. */ punchPlaces?: PunchPlace[]; /** The one break of the day is already taken: no second break is offered. */ breakTaken: boolean; employee: { id: string; name: string }; date: string; status: DayStatus; since: string | null; events: { kind: string; t: string }[]; inAt: string | null; outAt: string | null; breakMin: number; workedMin: number; shiftMin: number; fixedBreakMin: number; month: { daysPresent: number; workedMin: number; rows: DayLog[] } }
export interface TodayRow { inSpot?: PunchSpot | null; outSpot?: PunchSpot | null; id: string; name: string; mark: string; status: DayStatus; inAt: string | null; outAt: string | null; breakMin: number; workedMin: number; hasLogin: boolean; shiftMin: number; fixedBreakMin: number; /** Ids of the punch selfies; fetch the bytes from /teams/:tid/attendance/punch/:id/photo (kept out of the JSON). */ inPhotoId: string | null; outPhotoId: string | null }
export interface PunchPhoto { kind: string; t: string; photoId: string | null }
export interface EmployeeLog { employee: { id: string; name: string; loginEmail: string | null; hasPin: boolean; advance: number }; month: string; daysPresent: number; workedMin: number; rows: DayLog[] }
export const LEAVE_TYPES = ["casual", "sick", "earned", "unpaid"] as const;
export const MyLeaveSchema = z.object({ type: z.enum(LEAVE_TYPES).default("casual"), fromDate: date, toDate: date, reason: text(200).default("") }).refine((v) => v.toDate >= v.fromDate, { message: "End date is before the start date", path: ["toDate"] });
export const LeaveSchema = z.object({ employeeId: z.string().uuid(), type: z.enum(LEAVE_TYPES).default("casual"), fromDate: date, toDate: date, reason: text(200).default("") }).refine((v) => v.toDate >= v.fromDate, { message: "End date is before the start date", path: ["toDate"] });
export interface LeaveRow { id: string; employeeId: string; name: string; type: string; fromDate: string; toDate: string; days: number; reason: string; status: "pending" | "approved" | "rejected" | "cancelled" }
export const PayrollRunSchema = z.object({ month: MonthSchema });
export interface PayrollRow extends Partial<EmployeeBank> { /** Their mobile, to send the slip. */ phone?: string; id: string; employeeId: string; name: string; basic: number; daysPaid: number; daysInMonth: number; absentDays: number; earned: number; advance: number; netPay: number; paidOn: string | null; accountName: string | null; /** Last working day, when the person has left. */ leftOn: string | null; leftReason: string }
export const PayrollPaySchema = z.object({ month: MonthSchema, accountId: z.string().uuid(), date: date.optional(), employeeIds: z.array(z.string().uuid()).max(500).optional() });
export const PayrollUndoSchema = z.object({ month: MonthSchema, employeeId: z.string().uuid() });
export interface PayrollView { month: string; rows: PayrollRow[]; total: number; basic: number; advance: number; toPay: number; /** Working employees with no basic salary set: they are not in the rows until a salary is entered. */ noSalary?: { id: string; name: string }[]; /** Months already over (of the last three) with salary still to pay, newest first. */ due?: PayrollDue[] }
export interface PayrollDue { month: string; people: number; toPay: number }

// ---- CRM ----
export const LEAD_STAGES = ["new", "contacted", "quote", "won", "lost"] as const;
export const LeadSchema = z.object({ name, phone: text(20).default(""), source: text(60).default(""), interest: text(120).default(""), stage: z.enum(LEAD_STAGES).default("new"), ownerName: text(60).default(""), note: text(300).default("") });
export const LeadUpdateSchema = patchOf(LeadSchema);
export interface LeadRow { id: string; name: string; phone: string; source: string; interest: string; stage: (typeof LEAD_STAGES)[number]; ownerName: string; note: string; createdAt: string }
export const FollowupSchema = z.object({ partyName: name, partyId: z.string().uuid().nullable().optional(), leadId: z.string().uuid().nullable().optional(), dueAt: z.string().min(10).max(40), about: text(200).default(""), ownerName: text(60).default(""), kind: z.enum(["call", "reminder"]).default("call") });
export const FollowupUpdateSchema = patchOf(FollowupSchema.extend({ done: z.boolean() }));
export interface FollowupRow { id: string; partyName: string; partyId?: string | null; leadId: string | null; dueAt: string; about: string; ownerName: string; kind: "call" | "reminder"; done: boolean }
