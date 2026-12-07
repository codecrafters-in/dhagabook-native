"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { PaymentItem } from "@dhagabook/shared";
import { ApiError, payments } from "../../lib/api";
import { inr } from "../../lib/money";
import { Button, ErrorText, Skeleton } from "../../components/ui";
import { useSession } from "../session";

export default function Payments() {
  const s = useSession();
  const [items, setItems] = useState<PaymentItem[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState<string>();
  const load = useCallback((cursor?: string) => payments.list(s.team.id, { cursor }).then((p) => { setItems((c) => (cursor && c ? [...c, ...p.items] : p.items)); setNext(p.nextCursor); }, (e) => setError(e instanceof ApiError ? e.message : "Could not load.")), [s.team.id]);
  useEffect(() => { void load(); }, [load]);
  return (
    <>
      <div className="page-h"><h1>Payments</h1>
        <span className="inline"><Link className="btn ghost sm" href="/app/daybook">Day book</Link><Link className="btn ghost sm" href="/app/expenses">Expenses</Link>
          {s.can("payments", "create") && <><Link className="btn ghost sm" href="/app/payments/new?kind=payment">Pay vendor</Link><Link className="btn sm" href="/app/payments/new?kind=receipt">Receive payment</Link></>}</span>
      </div>
      <ErrorText>{error}</ErrorText>
      {!items ? <div className="card" aria-busy="true"><Skeleton h={140} /></div> : items.length === 0 ? <div className="card"><p style={{ margin: 0 }}>No payments yet.</p></div> : (
        <div className="card tbl-wrap" tabIndex={0}><table className="tbl"><thead><tr><th>Number</th><th>Date</th><th>Party</th><th>Book</th><th>Status</th><th className="num">Amount</th><th className="num">Deduction</th></tr></thead><tbody>
          {items.map((p) => <tr key={p.id} className={p.status === "cancelled" ? "arch" : undefined}><td><Link href={`/app/payments/${p.id}`}>{p.number}</Link></td><td>{p.date}</td><td>{p.partyName}</td><td>{p.book.toUpperCase()}</td><td>{p.kind === "payment" ? "paid · " : ""}{p.status}</td><td className="num">{inr(p.amount)}</td><td className="num">{p.deduction ? inr(p.deduction) : ""}</td></tr>)}
        </tbody></table></div>
      )}
      {next && <p style={{ textAlign: "center" }}><Button variant="ghost" onClick={() => void load(next)}>Load more</Button></p>}
    </>
  );
}
