"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { SalesDocItem } from "@dhagabook/shared";
import { ApiError, sales } from "../../lib/api";
import { inr } from "../../lib/money";
import { Button, ErrorText, Skeleton } from "../../components/ui";
import { useSession } from "../session";

export default function Purchase() {
  const s = useSession();
  const [kind, setKind] = useState("bill");
  const [items, setItems] = useState<SalesDocItem[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState<string>();
  const run = useCallback((cursor?: string) => sales.list(s.team.id, { kind, cursor }).then((p) => { setItems((c) => (cursor && c ? [...c, ...p.items] : p.items)); setNext(p.nextCursor); setError(undefined); }, (e) => setError(e instanceof ApiError ? e.message : "Could not load.")), [s.team.id, kind]);
  useEffect(() => { setItems(null); void run(); }, [run]);
  return (
    <>
      <div className="page-h"><h1>Purchase</h1>
        <span className="inline"><Link className="btn ghost sm" href="/app/payments/new?kind=payment">Pay vendor</Link>{s.can("purchase", "create") && <Link className="btn sm" href="/app/purchase/new">New bill</Link>}</span></div>
      <div className="seg" role="group" aria-label="Type">{[["bill", "Bills"], ["debit_note", "Debit notes"]].map(([k, l]) => <button key={k} type="button" className="chip" aria-pressed={kind === k} onClick={() => setKind(k!)}>{l}</button>)}</div>
      <ErrorText>{error}</ErrorText>
      {!items ? <div className="card" aria-busy="true"><Skeleton h={140} /></div> : items.length === 0 ? <div className="card"><p style={{ margin: 0 }}>Nothing here yet.</p></div> : (
        <div className="card tbl-wrap" tabIndex={0}><table className="tbl"><thead><tr><th>Number</th><th>Date</th><th>Vendor</th><th>Book</th><th>Status</th><th className="num">Total</th></tr></thead><tbody>
          {items.map((d) => <tr key={d.id} className={d.status === "cancelled" ? "arch" : undefined}><td><Link href={`/app/sales/${d.id}`}>{d.number}</Link></td><td>{d.date}</td><td>{d.partyName}</td><td>{d.book.toUpperCase()}</td><td>{d.status}</td><td className="num">{inr(d.total)}</td></tr>)}
        </tbody></table></div>
      )}
      {next && <p style={{ textAlign: "center" }}><Button variant="ghost" onClick={() => void run(next)}>Load more</Button></p>}
    </>
  );
}
