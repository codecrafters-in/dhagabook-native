import type { DayEntry, LedgerRow } from "@dhagabook/shared";

export interface Statement { opening: number; rows: LedgerRow[]; debit: number; credit: number; closing: number }

/** Cut a party's full ledger to a date range. Opening is the running balance just before the first row in range; empty `from`/`to` means no limit. */
export function statementWindow(all: LedgerRow[], from: string, to: string): Statement {
  const before = all.filter((r) => from && r.date < from);
  const rows = all.filter((r) => (!from || r.date >= from) && (!to || r.date <= to));
  const first = rows[0];
  const opening = before.length ? before[before.length - 1]!.balance : first ? Math.round((first.balance - first.debit + first.credit) * 100) / 100 : 0;
  const debit = Math.round(rows.reduce((a, r) => a + r.debit, 0) * 100) / 100;
  const credit = Math.round(rows.reduce((a, r) => a + r.credit, 0) * 100) / 100;
  const closing = rows.length ? rows[rows.length - 1]!.balance : opening;
  return { opening, rows, debit, credit, closing };
}

/** Plain-text statement for sharing. */
export function statementText(name: string, from: string, to: string, st: Statement, fmt: (n: number) => string): string {
  const head = [`Statement: ${name}`, `${from || "Start"} to ${to || "today"}`, `Opening ${fmt(st.opening)}`];
  const lines = st.rows.map((r) => `${r.date}  ${r.ref || r.kind}  ${r.debit ? `Dr ${fmt(r.debit)}` : `Cr ${fmt(r.credit)}`}  Bal ${fmt(r.balance)}`);
  return [...head, ...lines, `Closing ${fmt(st.closing)}`].join("\n");
}

export const DAY_TYPES = ["Receipt", "Payment", "Expense", "Transfer"] as const;

/** Filter day-book rows like web: by type and by text in the entry number or party. Transfers do not count in the totals. */
export function dayView(rows: DayEntry[], type: string, q: string) {
  const t = q.trim().toLowerCase();
  const shown = rows.filter((r) => (!type || r.type === type) && (!t || `${r.ref} ${r.party}`.toLowerCase().includes(t)));
  const real = shown.filter((r) => r.type !== "Transfer");
  const totalIn = real.reduce((a, r) => a + r.inAmt, 0);
  const totalOut = real.reduce((a, r) => a + r.outAmt, 0);
  return { shown, totalIn, totalOut, net: totalIn - totalOut };
}
