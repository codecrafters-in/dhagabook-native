"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { AgeingRow } from "@dhagabook/shared";
import { ApiError, parties } from "../../lib/api";
import { inr } from "../../lib/money";
import { ErrorText, Select, Skeleton } from "../../components/ui";
import { useSession } from "../session";

export default function Ageing() {
  const s = useSession();
  const [type, setType] = useState("receivable"), [book, setBook] = useState("gst");
  const [asOf, setAsOf] = useState(new Date().toISOString().slice(0, 10));
  const [rows, setRows] = useState<AgeingRow[] | null>(null);
  const [error, setError] = useState<string>();
  useEffect(() => { setRows(null); parties.ageing(s.team.id, type, book, asOf).then((r) => { setRows(r); setError(undefined); }, (e) => setError(e instanceof ApiError ? e.message : "Could not load.")); }, [s.team.id, type, book, asOf]);
  return (
    <>
      <div className="page-h"><h1>Ageing</h1></div>
      <div className="card" style={{ marginBottom: 16 }}><div className="grid c3">
        <Select label="Report" value={type} onChange={(e) => setType(e.target.value)}><option value="receivable">To receive</option><option value="payable">To pay</option></Select>
        <Select label="Book" value={book} onChange={(e) => setBook(e.target.value)}><option value="gst">GST</option>{s.team.ch && <option value="ch">CH</option>}</Select>
        <label className="field">As on<input type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} style={{ minHeight: 44, width: "100%", padding: "0 12px", font: "inherit", border: "1px solid var(--color-border)", borderRadius: 10 }} /></label>
      </div></div>
      <ErrorText>{error}</ErrorText>
      {!rows ? <div className="card" aria-busy="true"><Skeleton h={120} /></div> : rows.length === 0 ? <div className="card"><p style={{ margin: 0 }}>Nothing outstanding.</p></div> : (
        <div className="card tbl-wrap" tabIndex={0}><table className="tbl"><thead><tr><th>Party</th><th className="num">Not due</th><th className="num">1–30</th><th className="num">31–60</th><th className="num">61–90</th><th className="num">90+</th><th className="num">Total</th></tr></thead><tbody>
          {rows.map((r) => <tr key={r.partyId}><td><Link href={`/app/parties/${r.partyId}`}>{r.name}</Link></td><td className="num">{inr(r.notDue)}</td><td className="num">{inr(r.d1_30)}</td><td className="num">{inr(r.d31_60)}</td><td className="num">{inr(r.d61_90)}</td><td className="num">{inr(r.d90)}</td><td className="num"><strong>{inr(r.total)}</strong></td></tr>)}
        </tbody></table></div>
      )}
    </>
  );
}
