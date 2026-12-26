import type { DeleteBlocker, PurchaseOrder, PurchaseOrderPage, SalesDoc, SalesDocPage } from "@dhagabook/shared";
import { api } from "./api";

/** Purchase orders (apps/api/src/purchase-orders). Debit notes use the sales documents API (kind=debit_note). */
export const purchaseOrders = {
  list: (tid: string, f: { status?: string; archived?: "0"; partyId?: string; q?: string; from?: string; to?: string; cursor?: string }, signal?: AbortSignal) => {
    const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v) as [string, string][]); qs.set("limit", "50");
    return api<PurchaseOrderPage>(`/teams/${tid}/purchase/orders?${qs}`, { auth: true, signal });
  },
  get: (tid: string, id: string) => api<PurchaseOrder>(`/teams/${tid}/purchase/orders/${id}`, { auth: true }),
  deleteCheck: (tid: string, id: string) => api<{ blockers: DeleteBlocker[] }>(`/teams/${tid}/purchase/orders/${id}/delete-check`, { auth: true }),
  create: (tid: string, body: Record<string, unknown>) => api<PurchaseOrder>(`/teams/${tid}/purchase/orders`, { body, auth: true }),
  update: (tid: string, id: string, body: Record<string, unknown>) => api<PurchaseOrder>(`/teams/${tid}/purchase/orders/${id}`, { method: "PUT", body, auth: true }),
  receive: (tid: string, id: string, body: Record<string, unknown>, key: string) => api<PurchaseOrder>(`/teams/${tid}/purchase/orders/${id}/receive`, { body, auth: true, headers: { "idempotency-key": key } }),
  toBill: (tid: string, id: string, body: Record<string, unknown>, key: string) => api<{ billId: string; order: PurchaseOrder }>(`/teams/${tid}/purchase/orders/${id}/bill`, { body, auth: true, headers: { "idempotency-key": key } }),
  removeDraft: (tid: string, id: string) => api<{ ok: true }>(`/teams/${tid}/purchase/orders/${id}`, { method: "DELETE", auth: true }),
  cancel: (tid: string, id: string, reason: string) => api<PurchaseOrder>(`/teams/${tid}/purchase/orders/${id}/cancel`, { body: { reason }, auth: true }),
};

/** Debit notes are bills of kind debit_note in the sales documents tables, read through the purchase document routes. */
export const debitNotes = {
  list: (tid: string, f: { kind?: "bill" | "debit_note"; archived?: "0"; q?: string; partyId?: string; from?: string; to?: string; cursor?: string }, signal?: AbortSignal) => {
    const qs = new URLSearchParams(Object.entries({ kind: "debit_note", ...f }).filter(([, v]) => v) as [string, string][]); qs.set("limit", "50");
    return api<SalesDocPage>(`/teams/${tid}/purchase/docs?${qs}`, { auth: true, signal });
  },
  get: (tid: string, id: string) => api<SalesDoc>(`/teams/${tid}/purchase/docs/${id}`, { auth: true }),
  create: (tid: string, billId: string, body: Record<string, unknown>, key: string) => api<SalesDoc>(`/teams/${tid}/sales/docs/${billId}/credit-note`, { body, auth: true, headers: { "idempotency-key": key } }),
};
