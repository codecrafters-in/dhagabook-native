import type { ProductPage, SalesDocPage } from "@dhagabook/shared";
import { alertsFrom, mergeSeen, type Alert, type AlertState } from "./alerts";
import { api } from "./client";
import { todayIso } from "./format";
import { kvGet, kvSet } from "./store";

const KEY = "dhagabook.alerts";

export async function loadState(): Promise<AlertState> {
  try {
    const v = JSON.parse((await kvGet(KEY)) ?? "{}") as Partial<AlertState>;
    return { read: Array.isArray(v.read) ? v.read : [], seen: v.seen && typeof v.seen === "object" ? v.seen : {} };
  } catch { return { read: [], seen: {} }; }
}
export const saveState = (s: AlertState): Promise<void> => kvSet(KEY, JSON.stringify(s));

/** Everything the bell and the Alerts screen show. Each source that fails is skipped, so one slow report never hides the rest. */
export async function fetchAlerts(): Promise<{ alerts: Alert[]; state: AlertState; today: string }> {
  const today = todayIso();
  const none = { items: [], nextCursor: null } as SalesDocPage;
  const [overdue, bills, low, einv, state] = await Promise.all([
    api.get<SalesDocPage>("/sales/docs", { kind: "invoice", pay: "overdue", limit: 15 }).catch(() => none),
    api.get<SalesDocPage>("/purchase/docs", { pay: "unpaid", limit: 50 }).catch(() => none),
    api.get<ProductPage>("/products", { stock: "low", limit: 100 }).catch(() => null),
    api.get<SalesDocPage>("/sales/docs", { kind: "invoice", einv: "pending", limit: 20 }).catch(() => none),
    loadState(),
  ]);
  const alerts = alertsFrom({ overdue: overdue.items, bills: bills.items, lowCount: low?.items.length ?? 0, einv: einv.items }, today);
  const seen = mergeSeen(state.seen, alerts, today);
  const next = { read: state.read.filter((r) => alerts.some((a) => a.id === r)), seen };
  if (JSON.stringify(next) !== JSON.stringify(state)) void saveState(next);
  return { alerts, state: next, today };
}
