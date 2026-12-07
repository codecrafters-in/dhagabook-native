"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { DayBook } from "@dhagabook/shared";
import { ApiError, payments } from "../../lib/api";
import { inr } from "../../lib/money";
import { ErrorText, Select, Skeleton } from "../../components/ui";
import { useSession } from "../session";

const box = { minHeight: 44, width: "100%", padding: "0 12px", font: "inherit", border: "1px solid var(--color-border)", borderRadius: 10 } as const;

export default function DayBookPage() {
  const s = useSession();
  const today = new Date().toISOString().slice(0, 10);
  const [from, setFrom] = useState(today), [to, setTo] = useState(today), [book, setBook] = useState("");
  const [d, setD] = useState<DayBook | null>(null);
  const [error, setError] = useState<string>();
  useEffect(() => { setD(null); payments.dayBook(s.team.id, from, to, book).then((x) => { setD(x); setError(undefined); }, (e) => setError(e instanceof ApiError ? e.message : "Could not load.")); }, [s.team.id, from, to, book]);
  return (
    <>
      <div className="page-h"><div><p className="muted" style={{ margin: 0 }}><Link href="/app/payments">Payments</Link></p><h1>Day book</h1></div></div>
      <div className="card" style={{ marginBottom: 16 }}><div className="grid c3">
        <label className="field">From<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} style={box} /></label>
        <label className="field">To<input type="date" value={to} onChange={(e) => setTo(e.target.value)} style={box} /></label>
        {s.team.ch ? <Select label="Book" value={book} onChange={(e) => setBook(e.target.value)}><option value="">Both</option><option value="gst">GST</option><option value="ch">CH</option></Select> : null}
      </div></div>
      <ErrorText>{error}</ErrorText>
      {!d ? <div className="card" aria-busy="true"><Skeleton h={120} /></div> : d.rows.length === 0 ? <div className="card"><p style={{ margin: 0 }}>No cash or bank movements in this period.</p></div> : (
        <div className="card tbl-wrap" tabIndex={0}><table className="tbl"><thead><tr><th>Date</th><th>Type</th><th>Reference</th><th>Party</th><th>Account</th><th>Book</th><th className="num">In</th><th className="num">Out</th></tr></thead><tbody>
          {d.rows.map((r, i) => <tr key={i}><td>{r.date}</td><td>{r.kind}</td><td>{r.ref}</td><td>{r.party}</td><td>{r.account}</td><td>{r.book.toUpperCase()}</td><td className="num">{r.inAmt ? inr(r.inAmt) : ""}</td><td className="num">{r.outAmt ? inr(r.outAmt) : ""}</td></tr>)}
          <tr><td colSpan={6}><strong>Total</strong></td><td className="num" data-testid="total-in"><strong>{inr(d.totalIn)}</strong></td><td className="num"><strong>{inr(d.totalOut)}</strong></td></tr>
        </tbody></table></div>
      )}
    </>
  );
}
