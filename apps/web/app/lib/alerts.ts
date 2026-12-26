import { parties, payments, stock } from "./api";
import { todayIso } from "./dates";
import { rs } from "../components/sales-bits";

export type AlertCat = "tax" | "stock" | "pay" | "team";
export interface Note { id: string; cat: AlertCat; tone: "red" | "yellow" | "blue"; title: string; text: string; href: string; cta: string }

/** Who owes us and for how long across both books (the second book only when the person may see it), one row per customer, the same figures as Home and Customers. */
export async function receivableAgeing(teamId: string, today: string, ch: boolean) {
  const [g, c] = await Promise.all([parties.ageing(teamId, "receivable", "gst", today), ch ? parties.ageing(teamId, "receivable", "ch", today).catch(() => []) : []]);
  const by = new Map<string, (typeof g)[number]>();
  for (const r of [...g, ...c]) {
    const e = by.get(r.partyId);
    if (!e) { by.set(r.partyId, { ...r }); continue; }
    e.notDue += r.notDue; e.d1_30 += r.d1_30; e.d31_60 += r.d31_60; e.d61_90 += r.d61_90; e.d90 += r.d90; e.total += r.total;
  }
  return [...by.values()].sort((a, b) => b.total - a.total);
}

/** What needs a look right now, built from the books. Shared by the bell in the top bar and the Notifications page so they never disagree. */
export async function buildAlerts(teamId: string, who: { email: string; emailVerified: boolean; ch: boolean }): Promise<Note[]> {
  const out: Note[] = [];
  const today = todayIso();
  const overdue = await receivableAgeing(teamId, today, who.ch).catch(() => null);
  if (overdue) {
    const rows = overdue.filter((r) => r.d1_30 + r.d31_60 + r.d61_90 + r.d90 > 0), sum = rows.reduce((a, r) => a + r.d1_30 + r.d31_60 + r.d61_90 + r.d90, 0);
    if (rows.length) out.push({ id: `overdue:${rows.length}:${Math.round(sum)}`, cat: "pay", tone: "red", title: `${rs(sum)} is overdue`, text: `${rows.length} customer${rows.length > 1 ? "s have" : " has"} not paid on time.`, href: "/app/followups", cta: "Chase payments" });
  }
  const from = new Date(); const f = `${from.getFullYear()}-${String(from.getMonth() + 1).padStart(2, "0")}-01`;
  const ps = await payments.summary(teamId, f, today).catch(() => null);
  if (ps && ps.chequesPendingCount > 0) out.push({ id: `cheques:${ps.chequesPendingCount}:${Math.round(ps.chequesPending)}`, cat: "pay", tone: "yellow", title: `${ps.chequesPendingCount} cheque${ps.chequesPendingCount > 1 ? "s" : ""} waiting to clear`, text: `${rs(ps.chequesPending)} is not in the bank yet.`, href: "/app/payments", cta: "See cheques" });
  const st = await stock.overview(teamId, { below: true }).catch(() => null);
  if (st && st.kpis.belowAlert > 0) out.push({ id: `low:${st.kpis.belowAlert}`, cat: "stock", tone: "yellow", title: `${st.kpis.belowAlert} design${st.kpis.belowAlert > 1 ? "s are" : " is"} below the alert level`, text: "Reorder before the shelf is empty.", href: "/app/stock", cta: "Open stock" });
  if (st && st.kpis.slowMoving > 0) out.push({ id: `slow:${st.kpis.slowMoving}`, cat: "stock", tone: "blue", title: `${st.kpis.slowMoving} design${st.kpis.slowMoving > 1 ? "s have" : " has"} not sold in 90 days`, text: "Money is sitting on the shelf.", href: "/app/stock?slow=1", cta: "See slow stock" });
  if (!who.emailVerified) out.push({ id: "verify", cat: "team", tone: "blue", title: "Verify your email", text: "You need it to accept team invites and reset your password.", href: `/verify-email?email=${encodeURIComponent(who.email)}`, cta: "Verify now" });
  return out;
}

export const READ_KEY = "dhagabook.notifications.read";
export const readSet = (): Set<string> => { try { return new Set(JSON.parse(localStorage.getItem(READ_KEY) ?? "[]") as string[]); } catch { return new Set(); } };

const SNOOZE_KEY = "dhagabook.notifications.snooze";
const OFF_KEY = "dhagabook.notifications.off";
const read = <T,>(k: string, d: T): T => { try { return JSON.parse(localStorage.getItem(k) ?? "") as T; } catch { return d; } };
/** Alerts put off until tomorrow (id to time in ms). Past ones are dropped. */
const snoozed = (): Record<string, number> => Object.fromEntries(Object.entries(read<Record<string, number>>(SNOOZE_KEY, {})).filter(([, t]) => t > Date.now()));
export const snooze = (id: string, days = 1) => { try { localStorage.setItem(SNOOZE_KEY, JSON.stringify({ ...snoozed(), [id]: Date.now() + days * 86400000 })); } catch { /* private mode */ } };
/** Kinds of alert the person turned off on this device. */
export const offCats = (): AlertCat[] => read<AlertCat[]>(OFF_KEY, []);
export const setOffCats = (c: AlertCat[]) => { try { localStorage.setItem(OFF_KEY, JSON.stringify(c)); } catch { /* private mode */ } };
/** Alerts still to show: not read, not snoozed, and of a kind that is switched on. */
export const unseen = (all: Note[]): Note[] => { const r = readSet(), s = snoozed(), off = offCats(); return all.filter((n) => !r.has(n.id) && !(n.id in s) && !off.includes(n.cat)); };
