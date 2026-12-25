import type { AccountBalance, AgeingRow, BankEntry, FollowupRow, TransferItem } from "@dhagabook/shared";

/** Local yyyy-mm-dd of a Date. */
export const dayOf = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export type TaskTab = "today" | "week" | "overdue" | "done";
/** Each open task is in exactly one tab, like web: Overdue (time has passed), Today (later today), This week (tomorrow to 7 days). */
export function inTaskTab(r: Pick<FollowupRow, "dueAt" | "done">, tab: TaskTab, now: Date): boolean {
  if (tab === "done") return r.done;
  if (r.done) return false;
  const due = new Date(r.dueAt), d = dayOf(due), t0 = dayOf(now), wk = dayOf(new Date(now.getTime() + 7 * 86400_000));
  if (tab === "overdue") return due.getTime() < now.getTime();
  if (tab === "today") return d === t0 && due.getTime() >= now.getTime();
  return d > t0 && d <= wk;
}

/** Collections level by how late: 1 friendly, 2 second, 3 final. */
export const levelOf = (r: Pick<AgeingRow, "d31_60" | "d61_90" | "d90">): 1 | 2 | 3 => (r.d61_90 + r.d90 > 0 ? 3 : r.d31_60 > 0 ? 2 : 1);
export const overdueOf = (r: Pick<AgeingRow, "d1_30" | "d31_60" | "d61_90" | "d90">): number => r.d1_30 + r.d31_60 + r.d61_90 + r.d90;
export const oldestLabel = (r: Pick<AgeingRow, "d1_30" | "d31_60" | "d61_90" | "d90">): string => (r.d90 > 0 ? "Over 90 days" : r.d61_90 > 0 ? "61 to 90 days" : r.d31_60 > 0 ? "31 to 60 days" : "1 to 30 days");

/** Merge GST and CH ageing rows of the same customer. */
export function mergeAgeing(rows: AgeingRow[]): AgeingRow[] {
  const by = new Map<string, AgeingRow>();
  for (const r of rows) {
    const e = by.get(r.partyId);
    if (!e) { by.set(r.partyId, { ...r }); continue; }
    e.notDue += r.notDue; e.d1_30 += r.d1_30; e.d31_60 += r.d31_60; e.d61_90 += r.d61_90; e.d90 += r.d90; e.total += r.total;
  }
  return [...by.values()].sort((a, b) => b.total - a.total);
}

/** The WhatsApp reminder text, same words as web. */
export const reminderText = (name: string, over: number, oldest: string, money: (n: number) => string): string =>
  `Dear ${name}, a gentle reminder: ${money(over)} is overdue (oldest ${oldest}). Please arrange the payment. Thank you.`;

/** "2026-12-14T10:30" typed by hand -> ISO, or null when it is not a date and time. */
export function dueToIso(text: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{1,2}):(\d{2})$/.exec(text.trim());
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
/** ISO -> "yyyy-mm-ddThh:mm" local, for the edit box. Without a value: one hour from now. */
export function isoToLocal(iso?: string, now = new Date()): string {
  const d = iso ? new Date(iso) : new Date(now.getTime() + 3600_000);
  return `${dayOf(d)}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** Why a transfer cannot go ahead, in words; null when fine. Cash accounts cannot go below zero (the bank can, after a warning, like web). */
export function transferProblem(from: AccountBalance | undefined, to: AccountBalance | undefined, amount: number): string | null {
  if (!from || !to || from.id === to.id) return "Choose two different accounts.";
  if (!(amount > 0)) return "Enter an amount.";
  if (from.kind === "cash" && amount > from.balance) return `${from.name} has only ${from.balance}. A cash account cannot go below zero.`;
  return null;
}
export const needsConfirm = (from: AccountBalance | undefined, to: AccountBalance | undefined, amount: number): "overdraw" | "books" | null =>
  from && amount > from.balance ? "overdraw" : from && to && from.book !== to.book ? "books" : null;

export const accountName = (a: Pick<AccountBalance, "name" | "last4">): string => (a.last4 ? `${a.name} ${a.last4}` : a.name);

export interface PassLine { key: string; date: string; text: string; amount: number; tag: string }
/** Account passbook: statement lines plus transfers in and out of this account, newest first. */
export function passbook(accountId: string, entries: BankEntry[], transfers: TransferItem[]): PassLine[] {
  const out: PassLine[] = entries.map((e) => ({ key: `e${e.id}`, date: e.date, text: e.text, amount: e.amount, tag: e.matched ? (e.matchRef || "Matched") : "To match" }));
  for (const t of transfers) {
    if (t.fromAccountId === accountId) out.push({ key: `t${t.id}`, date: t.date, text: `Transfer to ${t.toName}${t.note ? `: ${t.note}` : ""}`, amount: -t.amount, tag: "Transfer" });
    else if (t.toAccountId === accountId) out.push({ key: `t${t.id}`, date: t.date, text: `Transfer from ${t.fromName}${t.note ? `: ${t.note}` : ""}`, amount: t.amount, tag: "Transfer" });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date));
}
