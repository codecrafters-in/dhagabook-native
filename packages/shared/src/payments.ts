import { z } from "zod";

const uuid = z.string().uuid();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
const money = z.number().min(0).max(100_000_000_000);

export const DEDUCTION_KINDS = ["kasar", "vatav", "discount"] as const;
export const PaymentSchema = z.object({
  kind: z.enum(["receipt", "payment"]).default("receipt"),
  partyId: uuid, accountId: uuid, book: z.enum(["gst", "ch"]).default("gst"),
  amount: money, deduction: money.default(0), deductionKind: z.enum(DEDUCTION_KINDS).optional(),
  date: date.optional(), note: z.string().trim().max(300).default(""),
}).superRefine((p, ctx) => {
  if (p.amount + p.deduction <= 0) ctx.addIssue({ code: "custom", message: "Enter an amount", path: ["amount"] });
  if (p.deduction > 0 && !p.deductionKind) ctx.addIssue({ code: "custom", message: "Say what the deduction is (kasar, vatav or discount)", path: ["deductionKind"] });
});
export const ExpenseSchema = z.object({ accountId: uuid, category: z.string().trim().min(1).max(60), amount: money.refine((n) => n > 0, "Enter an amount"), date: date.optional(), note: z.string().trim().max(300).default("") });
export const AccountTransferSchema = z.object({ fromAccountId: uuid, toAccountId: uuid, amount: money.refine((n) => n > 0, "Enter an amount"), date: date.optional(), note: z.string().trim().max(300).default("") })
  .refine((t) => t.fromAccountId !== t.toAccountId, { message: "Choose two different accounts", path: ["toAccountId"] });
export const CancelPaymentSchema = z.object({ reason: z.string().trim().min(3, "Say why").max(300) });

export interface Allocation { target: "invoice" | "opening"; id: string; ref: string; amount: number }
export interface PaymentInfo { id: string; kind: "receipt" | "payment"; book: "gst" | "ch"; number: string; partyId: string; partyName: string; accountId: string; amount: number; deduction: number; deductionKind: string; advanceLeft: number; date: string; note: string; status: string; cancelReason: string; allocations: Allocation[] }
export interface PaymentItem { id: string; kind: "receipt" | "payment"; book: "gst" | "ch"; number: string; partyName: string; amount: number; deduction: number; date: string; status: string }
export interface OpenBill { target: "invoice" | "opening"; id: string; ref: string; date: string; due: string; outstanding: number }
export interface LedgerRow { date: string; kind: string; ref: string; debit: number; credit: number; balance: number }
export interface AccountBalance { id: string; name: string; kind: "cash" | "bank"; book: "gst" | "ch"; balance: number }
export interface DayBookRow { date: string; kind: string; ref: string; party: string; account: string; accountId: string; inAmt: number; outAmt: number; book: "gst" | "ch" }
export interface DayBook { rows: DayBookRow[]; totalIn: number; totalOut: number }
export interface ExpenseItem { id: string; book: "gst" | "ch"; accountId: string; category: string; amount: number; date: string; note: string }

export interface DashboardData {
  salesToday: number; salesMonth: number; receivable: number; payable: number; cashAndBank: number; negativeStock: number;
  trend: { date: string; total: number }[]; topDesigns: { designNo: string; name: string; qty: number; amount: number }[];
}
export interface SalesByRow { label: string; qty: number; amount: number }
export interface StockSummaryDesign { productId: string; designNo: string; name: string; total: number; byGodown: Record<string, number> }
