"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { SalesDocItem } from "@dhagabook/shared";
import { ApiError, sales } from "../../lib/api";
import { inr } from "../../lib/money";
import { useDebounced } from "../../components/use-debounced";
import { Button, ErrorText, Skeleton } from "../../components/ui";
import { useSession } from "../session";

const TABS: [string, string][] = [["invoice", "Invoices"], ["quotation", "Quotations"], ["order", "Orders"], ["credit_note", "Credit notes"]];

export default function Sales() {
  const s = useSession();
  const [kind, setKind] = useState("invoice"), [q, setQ] = useState("");
  const dq = useDebounced(q, 300);
  const [items, setItems] = useState<SalesDocItem[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState<string>();
  const ac = useRef<AbortController | null>(null);
  const run = useCallback(async (cursor?: string) => {
    ac.current?.abort();
    const c = (ac.current = new AbortController());
    try {
      const p = await sales.list(s.team.id, { kind, q: dq, cursor }, c.signal);
      setItems((cur) => (cursor && cur ? [...cur, ...p.items] : p.items)); setNext(p.nextCursor); setError(undefined);
    } catch (e) { if (!c.signal.aborted) setError(e instanceof ApiError ? e.message : "Could not load."); }
  }, [s.team.id, kind, dq]);
  useEffect(() => { setItems(null); void run(); return () => ac.current?.abort(); }, [run]);
  const create = s.can("sales", "create");
  return (
    <>
      <div className="page-h"><h1>Sales</h1>
        {create && <span className="inline"><Link className="btn ghost sm" href="/app/sales/new?kind=quotation">Quotation</Link><Link className="btn ghost sm" href="/app/sales/new?kind=order">Order</Link><Link className="btn sm" href="/app/sales/new?kind=invoice">New invoice</Link></span>}
      </div>
      <div className="seg" role="group" aria-label="Type">{TABS.map(([k, l]) => <button key={k} type="button" className="chip" aria-pressed={kind === k} onClick={() => setKind(k)}>{l}</button>)}</div>
      <input type="search" aria-label="Search sales" placeholder="Search number or customer" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: "100%", minHeight: 44, padding: "0 12px", font: "inherit", border: "1px solid var(--color-border)", borderRadius: 10, marginBottom: 16 }} />
      <ErrorText>{error}</ErrorText>
      {!items ? <div className="card" aria-busy="true"><Skeleton h={160} /></div> : items.length === 0 ? <div className="card"><p style={{ margin: 0 }}>Nothing here yet.</p></div> : (
        <div className="card tbl-wrap" tabIndex={0}><table className="tbl"><thead><tr><th>Number</th><th>Date</th><th>Customer</th><th>Book</th><th>Status</th><th className="num">Total</th></tr></thead><tbody>
          {items.map((d) => <tr key={d.id} className={d.status === "cancelled" ? "arch" : undefined}><td><Link href={`/app/sales/${d.id}`}>{d.number}</Link></td><td>{d.date}</td><td>{d.partyName}</td><td>{d.book.toUpperCase()}</td><td>{d.status}</td><td className="num">{inr(d.total)}</td></tr>)}
        </tbody></table></div>
      )}
      {next && <p style={{ textAlign: "center" }}><Button variant="ghost" onClick={() => void run(next)}>Load more</Button></p>}
    </>
  );
}
