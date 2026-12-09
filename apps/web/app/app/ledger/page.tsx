"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { LedgerGroup, LedgerTotals } from "@dhagabook/shared";
import { ApiError, reports } from "../../lib/api";
import { downloadCsv } from "../../lib/csv";
import { Btn, Card, Empty, PageHead, Seg, Tbl } from "../../components/ds";
import { rupee } from "../parties/_c/fmt";
import { useSession } from "../session";

const ACC: { id: string; key: keyof LedgerTotals; label: string }[] = [
  { id: "debtors", key: "debtors", label: "Customers (debtors)" }, { id: "creditors", key: "creditors", label: "Vendors (creditors)" }, { id: "cash", key: "cash", label: "Cash in hand" }, { id: "bank", key: "bank", label: "Bank accounts" },
  { id: "sales", key: "sales", label: "Sales (before GST)" }, { id: "purchases", key: "purchases", label: "Purchases (before GST)" }, { id: "expenses", key: "expenses", label: "Expenses" }, { id: "gst", key: "gst", label: "GST payable" },
];

export default function Ledger() {
  const s = useSession();
  const [book, setBook] = useState<"gst" | "ch" | "both">("gst"), [sel, setSel] = useState("debtors");
  const [tot, setTot] = useState<LedgerTotals | null>(null), [grp, setGrp] = useState<LedgerGroup | null>(null), [error, setError] = useState<string>();
  useEffect(() => { reports.ledgerTotals(s.team.id, book).then((t) => { setTot(t); setError(undefined); }, (e) => setError(e instanceof ApiError ? e.message : "Could not load.")); }, [s.team.id, book]);
  useEffect(() => { setGrp(null); reports.ledgerGroup(s.team.id, sel, book).then(setGrp, () => setGrp({ head: [], rows: [] })); }, [s.team.id, sel, book]);
  const title = ACC.find((a) => a.id === sel)!.label;
  return (
    <>
      <PageHead title="Ledger" sub="Every account in one place">
        {s.team.ch && <Seg label="Book" items={[{ id: "gst", label: "GST" }, { id: "ch", label: "CH" }, { id: "both", label: "Both" }]} value={book} onChange={setBook} />}
        <Btn kind="secondary" icon="download" disabled={!grp?.rows.length} onClick={() => grp && downloadCsv(`ledger-${sel}.csv`, [grp.head, ...grp.rows.map((r) => [r.label, ...r.vals])])}>Export</Btn>
        <Link className="btn secondary" href="/app/cash-bank">Add account</Link>
      </PageHead>
      {error && <p className="err" role="alert">{error}</p>}
      <div className="pr-split2">
        <Card title="Accounts"><div className="pr-acc">{ACC.map((a) => <button key={a.id} type="button" aria-pressed={sel === a.id} onClick={() => setSel(a.id)}><span>{a.label}</span><span>{tot ? rupee(tot[a.key]) : "…"}</span></button>)}</div></Card>
        <Card title={title}>
          {!grp ? <div className="skel" style={{ height: 120 }} aria-busy="true" /> : grp.rows.length === 0 ? <Empty>No entries yet.</Empty> : (
            <Tbl min={460} head={grp.head.map((h, i) => ({ label: h, right: i > 0 }))}>
              {grp.rows.map((r) => <tr key={r.label}><td>{r.href ? <Link href={r.href}>{r.label}</Link> : r.label}</td>{r.vals.map((v, i) => <td key={i} className="r">{rupee(v)}</td>)}</tr>)}
            </Tbl>
          )}
        </Card>
      </div>
    </>
  );
}
