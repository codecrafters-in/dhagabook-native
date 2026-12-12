import type { Db } from "../db/db.service";

export interface Outstanding {
  /** Money still unpaid on open bills and opening balances, archived parties included. */
  total: number;
  /** The part of it already past its due date (opening balances count from their due or bill date). */
  overdue: number;
  /** How many parties have something unpaid. */
  parties: number;
  overdueParties: number;
  /** The part of `total` that belongs to archived parties, and how many of them. Shown as "Archived" wherever the total is shown. */
  archivedTotal: number;
  archivedParties: number;
  /** Money received (or paid) in advance that is not set against any bill. Not netted into `total`. */
  advances: number;
}

/**
 * The one definition of "how much is outstanding", used by Home, the Customers and Vendors cards, the Ledger and (through the same bill rules)
 * Ageing, Follow-ups and Notifications. `type` is receivable (customers owe us) or payable (we owe vendors). `book` null means every book
 * the caller can see. Archived parties that still owe are always included.
 */
export async function outstanding(db: Db, type: "receivable" | "payable", asOf: string, book: string | null = null): Promise<Outstanding> {
  const r = await db.one<Outstanding>(
    `WITH b AS (
       SELECT o.party_id, o.amount - coalesce((SELECT sum(a.amount) FROM payment_allocations a JOIN payments pm ON pm.id = a.payment_id WHERE a.opening_id = o.id AND pm.status = 'confirmed'), 0) AS amount, ($3::date - coalesce(o.due_date, o.bill_date)) AS late
         FROM opening_bills o WHERE o.type = $1 AND ($2::text IS NULL OR o.book = $2)
       UNION ALL
       SELECT d.party_id, d.total - coalesce((SELECT sum(c.total) FROM sales_docs c WHERE c.parent_id = d.id AND c.kind IN ('credit_note','debit_note') AND c.status <> 'cancelled'), 0)
                - coalesce((SELECT sum(a.amount) FROM payment_allocations a JOIN payments pm ON pm.id = a.payment_id WHERE a.invoice_id = d.id AND pm.status = 'confirmed'), 0), ($3::date - coalesce(d.due_date, d.doc_date))
         FROM sales_docs d WHERE d.kind = CASE WHEN $1 = 'receivable' THEN 'invoice' ELSE 'bill' END AND d.status <> 'cancelled' AND ($2::text IS NULL OR d.book = $2)),
     per AS (SELECT b.party_id, p.archived, sum(b.amount) AS amt, coalesce(sum(b.amount) FILTER (WHERE b.late > 0), 0) AS late_amt
               FROM b JOIN parties p ON p.id = b.party_id WHERE b.amount > 0 GROUP BY b.party_id, p.archived)
     SELECT coalesce(sum(amt), 0)::float8 AS total, coalesce(sum(late_amt), 0)::float8 AS overdue, count(*)::int AS parties, count(*) FILTER (WHERE late_amt > 0)::int AS "overdueParties",
            coalesce(sum(amt) FILTER (WHERE archived), 0)::float8 AS "archivedTotal", count(*) FILTER (WHERE archived)::int AS "archivedParties",
            (SELECT coalesce(sum(greatest(pm.amount - coalesce((SELECT sum(a.amount) FROM payment_allocations a WHERE a.payment_id = pm.id), 0), 0)), 0)::float8
               FROM payments pm WHERE pm.status = 'confirmed' AND pm.kind = CASE WHEN $1 = 'receivable' THEN 'receipt' ELSE 'payment' END AND ($2::text IS NULL OR pm.book = $2)) AS advances
     FROM per`, [type, book, asOf]);
  const round = (n: number) => Math.round(n * 100) / 100;
  return { ...r!, total: round(r!.total), overdue: round(r!.overdue), archivedTotal: round(r!.archivedTotal), advances: round(r!.advances) };
}
