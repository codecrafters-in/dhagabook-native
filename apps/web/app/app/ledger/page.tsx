"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { LedgerGroup, LedgerTotals } from "@dhagabook/shared";
import { ApiError, reports } from "../../lib/api";
import { downloadCsv } from "../../lib/csv";
import { Btn, Card, Empty, Input, PageHead, SearchBox, Seg, Tbl, type SortState } from "../../components/ds";
import { RSheet } from "../../components/rsheet";
import { longDate, rupee } from "../parties/_c/fmt";
import { useSession } from "../session";
import { isoLocal } from "../../lib/dates";

const ACC: { id: string; key: keyof LedgerTotals; label: string }[] = [
  { id: "debtors", key: "debtors", label: "Customers (debtors)" }, { id: "creditors", key: "creditors", label: "Vendors (creditors)" }, { id: "cash", key: "cash", label: "Cash in hand" }, { id: "bank", key: "bank", label: "Bank accounts" },
  { id: "sales", key: "sales", label: "Sales (before GST)" }, { id: "purchases", key: "purchases", label: "Purchases (before GST)" }, { id: "expenses", key: "expenses", label: "Expenses" }, { id: "gst", key: "gst", label: "GST still to pay to the government" },
];

export default function Ledger() {
  const s = useSession();
  const [book, setBook] = useState<"gst" | "ch" | "both">("gst"), [sel, setSel] = useState("debtors"), [asOf, setAsOf] = useState("");
  const [tot, setTot] = useState<LedgerTotals | null>(null), [grp, setGrp] = useState<LedgerGroup | null>(null), [error, setError] = useState<string>();
  useEffect(() => { reports.ledgerTotals(s.team.id, book).then((t) => { setTot(t); setError(undefined); }, (e) => setError(e instanceof ApiError ? e.message : "Could not load.")); }, [s.team.id, book]);
  useEffect(() => { setGrp(null); reports.ledgerGroup(s.team.id, sel, book, asOf).then(setGrp, () => setGrp({ head: [], rows: [] })); }, [s.team.id, sel, book, asOf]);
  const [gp, setGp] = useState<{ id: string; date: string; amount: number; challan: string; note: string }[]>([]), [gf, setGf] = useState({ date: isoLocal(new Date()), amount: "", challan: "" }), [gerr, setGerr] = useState<string>();
  const reloadGst = () => { reports.ledgerTotals(s.team.id, book).then(setTot, () => undefined); reports.ledgerGroup(s.team.id, "gst", book).then(setGrp, () => undefined); };
  useEffect(() => { if (sel === "gst") reports.gstPayments(s.team.id).then(setGp, () => setGp([])); }, [sel, s.team.id]);
  async function payGst(e: React.FormEvent) {
    e.preventDefault(); setGerr(undefined);
    try { setGp(await reports.addGstPayment(s.team.id, { date: gf.date, amount: Number(gf.amount), challan: gf.challan, note: "" })); setGf({ ...gf, amount: "", challan: "" }); reloadGst(); } catch (x) { setGerr(x instanceof ApiError ? x.message : "Could not save."); }
  }
  const [find, setFind] = useState(""), [sort, setSort] = useState<SortState | null>(null);
  useEffect(() => { setSort(null); setFind(""); }, [sel]);
  const shownRows = (() => {
    const base = (grp?.rows ?? []).filter((r) => !find.trim() || r.label.toLowerCase().includes(find.trim().toLowerCase()));
    if (!sort) return base;
    const i = Number(sort.key);
    return [...base].sort((a, b) => { const c = i < 0 ? a.label.localeCompare(b.label, "en", { numeric: true }) : (a.vals[i] ?? 0) - (b.vals[i] ?? 0); return sort.dir === "asc" ? c : -c; });
  })();
  const title = ACC.find((a) => a.id === sel)!.label, party = sel === "debtors" || sel === "creditors", addUp = party || sel === "cash" || sel === "bank" || sel === "expenses"; // monthly lists do not add up to a balance
  // A negative balance is the other side: a customer who has paid ahead owes nothing and is owed (Cr); a vendor we have over-paid is Dr.
  const money = (v: number, col: number, r: LedgerGroup["rows"][number]) => (r.adj && col < 2 ? "–" : party && col === grp!.head.length - 2 && v < 0 ? `${rupee(v)} ${sel === "debtors" ? "Cr" : "Dr"}` : rupee(v));
  const sums = grp ? grp.head.slice(1).map((_, i) => grp.rows.reduce((a, r) => a + (r.vals[i] ?? 0), 0)) : [];
  const total = (i: number) => (grp && grp.rows.length ? money(Math.round(sums[i]! * 100) / 100, i, { label: "", vals: [] }) : "");
  return (
    <>
      <PageHead title="Ledger" sub="Every account in one place">
        {s.team.ch && <Seg label="Book" items={[{ id: "gst", label: "GST" }, { id: "ch", label: "CH" }, { id: "both", label: "Both" }]} value={book} onChange={setBook} />}
        <Btn kind="secondary" icon="print" disabled={!grp?.rows.length} onClick={() => window.print()}>Print</Btn>
        <Btn kind="secondary" icon="download" disabled={!grp?.rows.length} onClick={() => grp && downloadCsv(`ledger-${sel}.csv`, [grp.head, ...grp.rows.map((r) => [r.label, ...r.vals])])}>Export</Btn>
        <Link className="btn secondary" href="/app/cash-bank">Add account</Link>
      </PageHead>
      {error && <p className="err" role="alert">{error}</p>}
      <div className="pr-split2 rs-hide">
        <Card title="Accounts"><div className="pr-acc">{ACC.map((a) => <button key={a.id} type="button" aria-pressed={sel === a.id} onClick={() => setSel(a.id)}><span>{a.id === "gst" && tot ? `GST to pay for ${new Date(`${tot.gstMonth}-01T00:00:00`).toLocaleDateString("en-IN", { month: "short", year: "numeric" })} (GSTR-3B)` : a.label}</span><span>{tot ? rupee(a.id === "gst" ? tot.gstMonthPayable : tot[a.key] as number) : "…"}</span></button>)}</div></Card>
        <Card title={title}>
          {party && grp && (grp.rows.length > 0 || asOf) && <div style={{ marginBottom: 10, display: "flex", gap: 10, flexWrap: "wrap", alignItems: "end" }}><SearchBox value={find} onChange={setFind} placeholder="Search by name" /><Input label="Balance as on" type="date" value={asOf} max={isoLocal(new Date())} onChange={(e) => setAsOf(e.target.value)} />{asOf && <Btn kind="secondary" onClick={() => setAsOf("")}>Today</Btn>}</div>}
          {!grp ? <div className="skel" style={{ height: 120 }} aria-busy="true" /> : grp.rows.length === 0 ? <Empty>No entries yet.</Empty> : shownRows.length === 0 ? <Empty>Nothing matches that search.</Empty> : (
            <Tbl cards compact={{ t: grp.head[0]!, a: grp.head[grp.head.length - 1]!, s: grp.head.length > 2 ? grp.head[1] : undefined, d: grp.head.length > 3 ? grp.head[2] : undefined }} min={460} sort={sort} onSort={(k) => setSort((c) => (c?.key === k ? (c.dir === "asc" ? { key: k, dir: "desc" } : null) : { key: k, dir: "asc" }))} head={grp.head.map((h, i) => ({ label: h, right: i > 0, sortKey: String(i - 1) }))} foot={addUp && grp.rows.length > 1 ? <tfoot><tr><td>Total</td>{sums.map((_, i) => <td key={i} className="r">{total(i)}</td>)}</tr></tfoot> : undefined}>
              {shownRows.map((r) => <tr key={r.label}><td>{r.href ? <Link href={r.href}>{r.label}</Link> : r.label}</td>{r.vals.map((v, i) => <td key={i} className="r">{money(v, i, r)}</td>)}</tr>)}
            </Tbl>
          )}
        </Card>
      </div>
      {sel === "gst" && tot && <p className="hint" style={{ margin: "0 0 8px" }}>The card shows this month's net tax from <Link href={`/app/gstr-3b?month=${tot.gstMonth}`}>GSTR-3B</Link>. Over all months, GST collected less input credit less what you paid is {rupee(tot.gst)}.</p>}
      {sel === "gst" && s.can("payments", "create") && (
        <Card title="GST paid to the government" sub="Record each challan so the amount still to pay comes down">
          <form onSubmit={(e) => void payGst(e)} style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
            <Input label="Date" type="date" value={gf.date} onChange={(e) => setGf({ ...gf, date: e.target.value })} />
            <Input label="Amount" type="number" min={0} step="any" inputMode="decimal" value={gf.amount} onChange={(e) => setGf({ ...gf, amount: e.target.value })} />
            <Input label="Challan number (optional)" value={gf.challan} maxLength={60} onChange={(e) => setGf({ ...gf, challan: e.target.value })} />
            <Btn type="submit" disabled={!(Number(gf.amount) > 0)}>Record payment</Btn>
          </form>
          {gerr && <p className="err" role="alert">{gerr}</p>}
          {gp.length > 0 && <Tbl head={[{ label: "Date" }, { label: "Challan" }, { label: "Amount", right: true }, { label: "" }]} min={420}>{gp.map((x) => <tr key={x.id}><td>{x.date}</td><td>{x.challan || "-"}</td><td className="r">{rupee(x.amount)}</td><td className="r">{s.can("payments", "delete") && <Btn kind="ghost" className="sm" onClick={() => void reports.removeGstPayment(s.team.id, x.id).then((l) => { setGp(l); reloadGst(); }, () => undefined)}>Remove</Btn>}</td></tr>)}</Tbl>}
        </Card>)}
      {grp && grp.rows.length > 0 && (
        <RSheet company={s.team.name} title={`Ledger: ${title}`} period={`As on ${longDate(isoLocal(new Date()))}${s.team.ch ? ` · Book: ${book === "both" ? "GST and CH" : book.toUpperCase()}` : ""} · Account total ${tot ? rupee(sel === "gst" ? tot.gstMonthPayable : (tot[ACC.find((a) => a.id === sel)!.key] as number)) : ""}`}
          head={grp.head.map((h, i) => ({ label: h, right: i > 0 }))} rows={grp.rows.map((r) => [r.label, ...r.vals.map((v, i) => money(v, i, r))])} foot={addUp && grp.rows.length > 1 ? ["Total", ...sums.map((_, i) => total(i))] : undefined} />
      )}
    </>
  );
}
