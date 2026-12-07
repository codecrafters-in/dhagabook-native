"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { LedgerRow } from "@dhagabook/shared";
import { ApiError, payments } from "../../../../lib/api";
import { inr } from "../../../../lib/money";
import { Button, ErrorText, Notice, Select, Skeleton } from "../../../../components/ui";
import { useSession } from "../../../session";

export default function Ledger() {
  const { id } = useParams<{ id: string }>();
  const s = useSession();
  const [book, setBook] = useState<"gst" | "ch">("gst");
  const [data, setData] = useState<{ rows: LedgerRow[]; closing: number } | null>(null);
  const [error, setError] = useState<string>(), [done, setDone] = useState<string>();
  const load = useCallback(() => { setData(null); payments.ledger(s.team.id, id, book).then((d) => { setData(d); setError(undefined); }, (e) => setError(e instanceof ApiError ? e.message : "Could not load.")); }, [s.team.id, id, book]);
  useEffect(() => { load(); }, [load]);
  return (
    <>
      <div className="page-h"><div><p className="muted" style={{ margin: 0 }}><Link href={`/app/parties/${id}`}>Party</Link></p><h1>Ledger</h1></div>
        <span className="inline">{s.team.ch && <Select label="Book" value={book} onChange={(e) => setBook(e.target.value as "gst" | "ch")}><option value="gst">GST</option><option value="ch">CH</option></Select>}
          {s.can("payments", "create") && <Button variant="ghost" size="sm" onClick={async () => { try { const r = await payments.applyAdvance(s.team.id, id, book); setDone(r.applied ? `${inr(r.applied)} of advance applied.` : "No advance to apply."); load(); } catch (e) { setError(e instanceof ApiError ? e.message : "Failed"); } }}>Apply advance</Button>}</span>
      </div>
      <ErrorText>{error}</ErrorText><Notice>{done}</Notice>
      {!data ? <div className="card" aria-busy="true"><Skeleton h={120} /></div> : (
        <div className="card tbl-wrap" tabIndex={0}><table className="tbl"><thead><tr><th>Date</th><th>Entry</th><th>Number</th><th className="num">Debit</th><th className="num">Credit</th><th className="num">Balance</th></tr></thead><tbody>
          {data.rows.map((r, i) => <tr key={i}><td>{r.date}</td><td>{r.kind.replace("_", " ")}</td><td>{r.ref}</td><td className="num">{r.debit ? inr(r.debit) : ""}</td><td className="num">{r.credit ? inr(r.credit) : ""}</td><td className="num">{inr(r.balance)}</td></tr>)}
          <tr><td colSpan={5}><strong>{data.closing >= 0 ? "Closing: party owes you" : "Closing: you owe the party (advance)"}</strong></td><td className="num" data-testid="closing"><strong>{inr(Math.abs(data.closing))}</strong></td></tr>
        </tbody></table></div>
      )}
    </>
  );
}
