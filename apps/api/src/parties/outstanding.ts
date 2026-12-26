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
 * Every open amount per party, in one list: old dues (opening balances) and invoices/bills still unpaid (credit notes taken off), as positive
 * amounts; money received or paid in advance and not set against any bill, as negative amounts (late = null). A bill that was settled for more
 * than it was worth shows up as a small negative amount too, so a party's sum is always what its ledger ends at.
 * Columns: party_id, type (receivable | payable), amount, late (days past due, null for advances).
 */
export const openAmountsCte = (asOf: string, book: string | null) => {
  const bk = (c: string) => (book ? `(${book}::text IS NULL OR ${c}.book = ${book})` : "TRUE");
  return `b AS (
       SELECT o.party_id, o.type, o.amount - coalesce((SELECT sum(a.amount) FROM payment_allocations a JOIN payments pm ON pm.id = a.payment_id WHERE a.opening_id = o.id AND pm.status = 'confirmed'), 0) AS amount, (${asOf}::date - coalesce(o.due_date, o.bill_date)) AS late
         FROM opening_bills o WHERE ${bk("o")}
       UNION ALL
       SELECT d.party_id, CASE WHEN d.kind = 'invoice' THEN 'receivable' ELSE 'payable' END, d.total - coalesce((SELECT sum(c.total) FROM sales_docs c WHERE c.parent_id = d.id AND c.kind IN ('credit_note','debit_note') AND c.status <> 'cancelled'), 0)
                - coalesce((SELECT sum(a.amount) FROM payment_allocations a JOIN payments pm ON pm.id = a.payment_id WHERE a.invoice_id = d.id AND pm.status = 'confirmed'), 0), (${asOf}::date - coalesce(d.due_date, d.doc_date))
         FROM sales_docs d WHERE d.kind IN ('invoice','bill') AND d.status <> 'cancelled' AND ${bk("d")}
       UNION ALL
       SELECT pm.party_id, CASE WHEN pm.kind = 'receipt' THEN 'receivable' ELSE 'payable' END,
              -greatest(pm.amount + pm.deduction - coalesce((SELECT sum(a.amount) FROM payment_allocations a WHERE a.payment_id = pm.id), 0), 0), NULL::int
         FROM payments pm WHERE pm.status = 'confirmed' AND NOT pm.refund AND ${bk("pm")})`;
};

/** One row per party and side: what it owes net of its own advances and over-settled bills, the part of that already past due, and any advance left over. */
export const partyNetCte = `net AS (
     SELECT b.party_id, b.type, greatest(sum(b.amount), 0) AS amt, -least(sum(b.amount), 0) AS adv,
            least(greatest(sum(b.amount), 0), greatest(coalesce(sum(b.amount) FILTER (WHERE b.late > 0 AND b.amount > 0), 0) + coalesce(sum(b.amount) FILTER (WHERE b.amount < 0), 0), 0)) AS late_amt,
            coalesce(sum(b.amount) FILTER (WHERE b.late BETWEEN -7 AND 0 AND b.amount > 0), 0) AS week_amt, count(*) FILTER (WHERE b.late BETWEEN -7 AND 0 AND b.amount > 0) AS week_n
       FROM b GROUP BY b.party_id, b.type)`;

/**
 * The one definition of "how much is outstanding", used by Home, the Customers and Vendors cards, the Ledger and (through the same bill rules)
 * Ageing, Follow-ups and Notifications. `type` is receivable (customers owe us) or payable (we owe vendors). `book` null means every book
 * the caller can see. Archived parties that still owe are always included. Each party is netted against its own advances, so `total` is the sum of
 * what the parties' ledgers end at (when positive) and `advances` is only what is left over beyond what they owe.
 */
export async function outstanding(db: Db, type: "receivable" | "payable", asOf: string, book: string | null = null): Promise<Outstanding> {
  const r = await db.one<Outstanding>(
    `WITH ${openAmountsCte("$3", "$2")}, ${partyNetCte},
     per AS (SELECT n.party_id, p.archived, n.amt, n.adv, n.late_amt FROM net n JOIN parties p ON p.id = n.party_id WHERE n.type = $1)
     SELECT coalesce(sum(amt), 0)::float8 AS total, coalesce(sum(late_amt), 0)::float8 AS overdue, count(*) FILTER (WHERE amt > 0)::int AS parties, count(*) FILTER (WHERE late_amt > 0)::int AS "overdueParties",
            coalesce(sum(amt) FILTER (WHERE archived), 0)::float8 AS "archivedTotal", count(*) FILTER (WHERE archived AND amt > 0)::int AS "archivedParties",
            coalesce(sum(adv), 0)::float8 AS advances
     FROM per`, [type, book, asOf]);
  const round = (n: number) => Math.round(n * 100) / 100;
  return { ...r!, total: round(r!.total), overdue: round(r!.overdue), archivedTotal: round(r!.archivedTotal), advances: round(r!.advances) };
}

/** The same figures per party: what each owes (net of its own advances) and any advance left over. Rows of the Ledger use this so they add up to `outstanding().total`. */
export async function outstandingByParty(db: Db, type: "receivable" | "payable", asOf: string, book: string | null = null): Promise<Map<string, { owed: number; advance: number }>> {
  const rows = await db.q<{ id: string; amt: number; adv: number }>(
    `WITH ${openAmountsCte("$3", "$2")}, ${partyNetCte} SELECT n.party_id AS id, n.amt::float8 AS amt, n.adv::float8 AS adv FROM net n WHERE n.type = $1`, [type, book, asOf]);
  return new Map(rows.map((r) => [r.id, { owed: Math.round(r.amt * 100) / 100, advance: Math.round(r.adv * 100) / 100 }]));
}

/** What one party owes us less what we owe them, over every book, advances included. */
export async function partyBalance(db: Db, partyId: string): Promise<number> {
  const r = await db.one<{ n: number }>(`WITH ${openAmountsCte("$2", null)} SELECT coalesce(sum(CASE WHEN b.type = 'receivable' THEN b.amount ELSE -b.amount END), 0)::float8 AS n FROM b WHERE b.party_id = $1`, [partyId, new Date().toISOString().slice(0, 10)]);
  return r?.n ?? 0;
}
