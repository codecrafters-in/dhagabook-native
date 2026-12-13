import { z } from "zod";

/** Agent commission: rules per agent, earned as customers pay, reversed by credit notes, paid out to the agent. */
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
export const COMMISSION_SCOPES = ["customer", "category", "product"] as const;
export type CommissionScope = (typeof COMMISSION_SCOPES)[number];

export const CommissionRuleSchema = z.object({ scope: z.enum(COMMISSION_SCOPES), targetId: z.string().uuid(), rate: z.number().min(0).max(100) });
export const CommissionPayoutSchema = z.object({
  amount: z.number().positive().max(99_999_999), date: date.optional(), mode: z.enum(["cash", "bank", "upi", "cheque"]).default("cash"),
  reference: z.string().trim().max(60).default(""), note: z.string().trim().max(200).default(""), accountId: z.string().uuid().optional(),
});
export const CommissionRangeSchema = z.object({ from: date.optional(), to: date.optional() });

export interface CommissionAgentRow {
  id: string; name: string; city: string; phone: string; commissionRate: number; commissionBasis: "payment" | "billing";
  customers: number; salesMonth: number; earned: number; reversed: number; paid: number; due: number; rules: number;
}
export interface CommissionAgentList { rows: CommissionAgentRow[]; agents: number; customers: number; salesMonth: number; earned: number; paid: number; due: number }
export interface CommissionRuleRow { id: string; scope: CommissionScope; targetId: string; targetName: string; rate: number }
export interface CommissionAgentDetail { agent: CommissionAgentRow; rules: CommissionRuleRow[] }
export interface CommissionStatementRow {
  date: string; kind: "earned" | "reversed" | "paid"; ref: string; party: string; base: number; rate: number; amount: number; id: string; /** The invoice this row came from (null for payouts), so the statement can link to it. */ invoiceId?: string | null;
}
export interface CommissionStatement {
  from: string; to: string; opening: number; earned: number; reversed: number; paid: number; due: number; rows: CommissionStatementRow[];
}
