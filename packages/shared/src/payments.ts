import { z } from "zod";

const uuid = z.string().uuid();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
const money = z.number().min(0).max(100_000_000_000);

/** The most one receipt or payment may be: a typing slip (an extra zero or two) is refused instead of posted. */
export const MAX_PAYMENT = 100_000_000;
export const DEDUCTION_KINDS = ["kasar", "vatav", "discount"] as const;
export const PAY_MODES = ["cash", "upi", "bank", "cheque", "card"] as const;
export const PaymentSchema = z.object({
  kind: z.enum(["receipt", "payment"]).default("receipt"),
  mode: z.enum(PAY_MODES).default("cash"), reference: z.string().trim().max(60).default(""),
  partyId: uuid, accountId: uuid, book: z.enum(["gst", "ch"]).default("gst"),
  amount: money, deduction: money.default(0), deductionKind: z.enum(DEDUCTION_KINDS).optional(),
  date: date.optional(), note: z.string().trim().max(300).default(""),
  /** Paying from one invoice or bill: that document is settled first, the rest goes oldest first. */
  againstId: uuid.optional(),
  /** With `againstId`: what happens to money beyond that document. "advance" (the default) keeps it as an advance for the party; "oldest" settles the party's older dues with it. */
  rest: z.enum(["advance", "oldest"]).default("advance"),
  /** Money given back for a credit note (or taken back for a debit note): settles no bill and cannot exceed the credit the party has. */
  refund: z.boolean().default(false),
}).superRefine((p, ctx) => {
  if (p.refund && p.deduction > 0) ctx.addIssue({ code: "custom", message: "A refund cannot have a deduction", path: ["deduction"] });
  if (p.amount > MAX_PAYMENT) ctx.addIssue({ code: "custom", message: "That amount is too large. Check the figure", path: ["amount"] });
  if (p.amount + p.deduction <= 0) ctx.addIssue({ code: "custom", message: "Enter an amount", path: ["amount"] });
  if (p.deduction > 0 && !p.deductionKind) ctx.addIssue({ code: "custom", message: "Say what the deduction is (kasar, vatav or discount)", path: ["deductionKind"] });
});
export const ExpenseSchema = z.object({ mode: z.enum(PAY_MODES).default("cash"), paidTo: z.string().trim().max(80).default(""), accountId: uuid, category: z.string().trim().min(1).max(60), amount: money.refine((n) => n > 0, "Enter an amount"), date: date.optional(), note: z.string().trim().max(300).default("") });
export const AccountTransferSchema = z.object({ fromAccountId: uuid, toAccountId: uuid, amount: money.refine((n) => n > 0, "Enter an amount"), date: date.optional(), note: z.string().trim().max(300).default("") })
  .refine((t) => t.fromAccountId !== t.toAccountId, { message: "Choose two different accounts", path: ["toAccountId"] });
export const ChequeSchema = z.object({ status: z.enum(["cleared", "bounced"]) });
export const AccountMetaSchema = z.object({ last4: z.string().trim().regex(/^[0-9]{0,4}$/, "Four digits").default(""), note: z.string().trim().max(60).default("") });
export const BankImportSchema = z.object({ accountId: uuid, rows: z.array(z.object({ date, text: z.string().trim().max(200), amount: z.number().min(-100_000_000_000).max(100_000_000_000).refine((n) => n !== 0, "Amount cannot be zero") })).min(1).max(1000) });
export const BankIgnoreSchema = z.object({ ignored: z.boolean() });
export const BankMatchSchema = z.object({
  to: z.enum(["payment", "expense", "party"]), id: uuid.optional(), partyId: uuid.optional(), category: z.string().trim().max(60).optional(),
}).superRefine((m, c) => {
  if (m.to === "payment" && !m.id) c.addIssue({ code: "custom", message: "Pick the payment", path: ["id"] });
  if (m.to === "party" && !m.partyId) c.addIssue({ code: "custom", message: "Pick the party", path: ["partyId"] });
});
/** Fixing a typo on a saved receipt: amount stays; cancel and re-enter to change it. */
export const PaymentEditSchema = z.object({ date, mode: z.enum(PAY_MODES), reference: z.string().trim().max(60).default(""), note: z.string().trim().max(300).default(""), accountId: uuid });
export const CancelPaymentSchema = z.object({ reason: z.string().trim().min(3, "Say why").max(300) });

export interface Allocation { target: "invoice" | "opening"; id: string; ref: string; amount: number }
export interface PaymentInfo { archived?: boolean; id: string; kind: "receipt" | "payment"; book: "gst" | "ch"; number: string; partyId: string; partyName: string; accountId: string; amount: number; deduction: number; deductionKind: string; advanceLeft: number; date: string; note: string; status: string; cancelReason: string; mode: string; reference: string; chequeStatus: string | null; allocations: Allocation[] }
export interface PaymentItem { id: string; kind: "receipt" | "payment"; book: "gst" | "ch"; number: string; partyId: string; partyName: string; amount: number; deduction: number; date: string; status: string; mode: string; reference: string; against: string; /** The invoices this payment was set against (for links). */ againstDocs?: { id: string; ref: string }[]; chequeStatus: string | null; accountName: string }
export interface TransferItem { id: string; date: string; fromAccountId: string; toAccountId: string; fromName: string; toName: string; amount: number; note: string }
export interface PaymentSummary { received: number; receivedCount: number; paid: number; paidCount: number; chequesPending: number; chequesPendingCount: number }
export interface ExpenseRow { id: string; accountId: string; book: "gst" | "ch"; date: string; category: string; paidTo: string; mode: string; note: string; amount: number; accountName: string }
export interface ExpenseReport { items: ExpenseRow[]; total: number; count: number; biggest: { category: string; amount: number } | null; categories: string[] }
export interface DayEntry { time: string; date: string; kind: string; type: string; ref: string; party: string; account: string; accountId: string; inAmt: number; outAmt: number; book: "gst" | "ch"; docId: string | null }
export interface DayEntries { rows: DayEntry[]; totalIn: number; totalOut: number }
export interface BankEntry { id: string; accountId: string; date: string; text: string; amount: number; matched: boolean; matchRef: string; candidates: { kind: "payment" | "expense"; id: string; ref: string }[] }
export interface OpenBill { target: "invoice" | "opening"; id: string; ref: string; date: string; due: string; outstanding: number }
export interface LedgerRow { date: string; kind: string; ref: string; id: string | null; debit: number; credit: number; balance: number }
export interface AccountBalance { id: string; name: string; kind: "cash" | "bank"; book: "gst" | "ch"; balance: number; last4: string; note: string; lastMatchedAt: string | null }
export interface ExpenseItem { id: string; book: "gst" | "ch"; accountId: string; category: string; amount: number; date: string; note: string }

export interface DashboardData {
  salesToday: number; salesMonth: number; receivable: number; payable: number; cashAndBank: number; negativeStock: number;
  trend: { date: string; total: number }[]; topDesigns: { designNo: string; name: string; qty: number; amount: number }[];
}
/** Cash in and out of the cash and bank accounts for a period. Operating, investing and financing; closing ties to the account balances. */
export interface CashFlowLine { label: string; amount: number }
export interface CashFlow { from: string; to: string; opening: number; operating: CashFlowLine[]; operatingTotal: number; investing: CashFlowLine[]; investingTotal: number; financing: CashFlowLine[]; financingTotal: number; net: number; closing: number; /** Today's balance of the same accounts, or null when the period ends before today. */ ledgerBalance: number | null }
export interface ProfitLoss { from: string; to: string; sales: number; cogs: number; grossProfit: number; expenses: { category: string; amount: number }[]; expensesTotal: number; net: number }
export interface SalesByRow { label: string; qty: number; amount: number; unit?: string; unitCode?: string }
export interface StockSummaryDesign { productId: string; designNo: string; name: string; total: number; byGodown: Record<string, number> }
