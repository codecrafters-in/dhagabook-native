import { parties, payments, stock } from "./api";
import { todayIso } from "./dates";
import { rs } from "../components/sales-bits";

export type AlertCat = "tax" | "stock" | "pay" | "team";
export interface Note { id: string; cat: AlertCat; tone: "red" | "yellow" | "blue"; title: string; text: string; href: string; cta: string }

/** What needs a look right now, built from the books. Shared by the bell in the top bar and the Notifications page so they never disagree. */
export async function buildAlerts(teamId: string, who: { email: string; emailVerified: boolean }): Promise<Note[]> {
  const out: Note[] = [];
  const today = todayIso();
  const overdue = await parties.ageing(teamId, "receivable", "gst", today).catch(() => null);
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
