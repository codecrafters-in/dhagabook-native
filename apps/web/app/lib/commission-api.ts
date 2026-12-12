import type { CommissionAgentDetail, CommissionAgentList, CommissionScope, CommissionStatement } from "@dhagabook/shared";
import { api } from "./api";

/** Agent commission: list, rules, statement, payouts. Every call is for the active team. */
const t = (tid: string, p: string) => `/teams/${tid}/commission${p}`;
export const commission = {
  agents: (tid: string) => api<CommissionAgentList>(t(tid, "/agents"), { auth: true }),
  agent: (tid: string, id: string) => api<CommissionAgentDetail>(t(tid, `/agents/${id}`), { auth: true }),
  statement: (tid: string, id: string, from: string, to: string) => api<CommissionStatement>(t(tid, `/agents/${id}/statement?from=${from}&to=${to}`), { auth: true }),
  setRule: (tid: string, id: string, body: { scope: CommissionScope; targetId: string; rate: number }) => api<{ id: string }>(t(tid, `/agents/${id}/rules`), { auth: true, body }),
  deleteRule: (tid: string, ruleId: string) => api(t(tid, `/rules/${ruleId}`), { auth: true, method: "DELETE" }),
  payout: (tid: string, id: string, body: { amount: number; date?: string; mode: string; reference: string; note: string; accountId?: string }) => api<{ id: string }>(t(tid, `/agents/${id}/payouts`), { auth: true, body }),
  cancelPayout: (tid: string, payoutId: string) => api(t(tid, `/payouts/${payoutId}/cancel`), { auth: true, method: "POST", body: {} }),
};
