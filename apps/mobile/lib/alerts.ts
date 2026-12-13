import type { SalesDocItem } from "@dhagabook/shared";
import { addDays } from "./forms";
import { rupees, shortDate } from "./format";

export type AlertKind = "overdue" | "bill" | "low" | "einv";
export interface Alert { id: string; kind: AlertKind; title: string; text: string; href: string }
export interface AlertState { read: string[]; seen: Record<string, string> }

/** Turn what the API returned into alerts. Pure, so it can be tested. */
export function alertsFrom(d: { overdue: SalesDocItem[]; bills: SalesDocItem[]; lowCount: number; einv: SalesDocItem[] }, today: string): Alert[] {
  const out: Alert[] = [];
  for (const x of d.overdue) {
    out.push({ id: `overdue:${x.id}`, kind: "overdue", title: `${x.partyName} owes ${rupees(x.outstanding)}`, text: `${x.number || "Invoice"} was due ${x.dueDate ? shortDate(x.dueDate) : "earlier"}. Send a reminder.`, href: `/invoice/${x.id}` });
  }
  const soon = addDays(today, 3);
  for (const x of d.bills) {
    if (!x.dueDate || x.dueDate > soon || x.outstanding <= 0) continue;
    out.push({ id: `bill:${x.id}`, kind: "bill", title: `Pay ${x.partyName} ${rupees(x.outstanding)}`, text: `${x.vendorBillNo || x.number || "Bill"} ${x.dueDate < today ? "was due" : "is due"} ${shortDate(x.dueDate)}.`, href: `/invoice/${x.id}?kind=bill` });
  }
  if (d.lowCount > 0) out.push({ id: `low:${d.lowCount}`, kind: "low", title: `${d.lowCount} item${d.lowCount > 1 ? "s are" : " is"} low on stock`, text: "Reorder before the shelf is empty.", href: "/catalog?cat=low" });
  if (d.einv.length > 0) out.push({ id: `einv:${d.einv.length}`, kind: "einv", title: `${d.einv.length} invoice${d.einv.length > 1 ? "s need" : " needs"} an e-invoice`, text: "Generate the IRN on the web app.", href: d.einv.length === 1 && d.einv[0] ? `/invoice/${d.einv[0].id}` : "/invoices" });
  return out;
}

/** Split alerts into the ones first seen today and the older ones. */
export function groupAlerts(alerts: Alert[], seen: Record<string, string>, today: string): { today: Alert[]; earlier: Alert[] } {
  const g = { today: [] as Alert[], earlier: [] as Alert[] };
  for (const a of alerts) ((seen[a.id] ?? today) >= today ? g.today : g.earlier).push(a);
  return g;
}

export const unreadCount = (alerts: Alert[], read: readonly string[]): number => alerts.filter((a) => !read.includes(a.id)).length;

/** Remember the day each alert first appeared; forget alerts that went away. */
export function mergeSeen(prev: Record<string, string>, alerts: Alert[], today: string): Record<string, string> {
  return Object.fromEntries(alerts.map((a) => [a.id, prev[a.id] ?? today]));
}
