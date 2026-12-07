"use client";
import { useEffect, useState } from "react";
import type { SalesByRow, StockSummaryDesign } from "@dhagabook/shared";
import { ApiError, api, reports } from "../../lib/api";
import { downloadCsv } from "../../lib/csv";
import { inr } from "../../lib/money";
import { Button, ErrorText, Select, Skeleton } from "../../components/ui";
import { useSession } from "../session";

const box = { minHeight: 44, width: "100%", padding: "0 12px", font: "inherit", border: "1px solid var(--color-border)", borderRadius: 10 } as const;
const DIMS: [string, string][] = [["design", "By design"], ["colour", "By colour"], ["size", "By size"], ["customer", "By customer"], ["stock", "Stock summary"]];

export default function Reports() {
  const s = useSession();
  const now = new Date().toISOString().slice(0, 10);
  const [dim, setDim] = useState("design"), [book, setBook] = useState("gst");
  const [from, setFrom] = useState(`${now.slice(0, 7)}-01`), [to, setTo] = useState(now);
  const [rows, setRows] = useState<SalesByRow[] | null>(null);
  const [stock, setStock] = useState<StockSummaryDesign[] | null>(null);
  const [godowns, setGodowns] = useState<{ id: string; name: string }[]>([]);
  const [error, setError] = useState<string>();
  useEffect(() => {
    setError(undefined);
    if (dim === "stock") { setStock(null); void api<{ id: string; name: string }[]>(`/teams/${s.team.id}/masters/godowns`, { auth: true }).then(setGodowns); reports.stock(s.team.id).then(setStock, (e) => setError(e instanceof ApiError ? e.message : "Could not load.")); }
    else { setRows(null); reports.salesBy(s.team.id, dim, from, to, book).then(setRows, (e) => setError(e instanceof ApiError ? e.message : "Could not load.")); }
  }, [s.team.id, dim, from, to, book]);
  const total = rows?.reduce((a, r) => a + r.amount, 0) ?? 0;
  return (
    <>
      <div className="page-h"><h1>Reports</h1></div>
      <div className="seg" role="group" aria-label="Report">{DIMS.map(([k, l]) => <button key={k} type="button" className="chip" aria-pressed={dim === k} onClick={() => setDim(k)}>{l}</button>)}</div>
      {dim !== "stock" && (
        <div className="card" style={{ marginBottom: 16 }}><div className="grid c3">
          <label className="field">From<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} style={box} /></label>
          <label className="field">To<input type="date" value={to} onChange={(e) => setTo(e.target.value)} style={box} /></label>
          {s.team.ch && <Select label="Book" value={book} onChange={(e) => setBook(e.target.value)}><option value="gst">GST</option><option value="ch">CH</option><option value="both">Both</option></Select>}
        </div></div>
      )}
      <ErrorText>{error}</ErrorText>
      {dim !== "stock" ? (!rows ? <div className="card" aria-busy="true"><Skeleton h={140} /></div> : rows.length === 0 ? <div className="card"><p style={{ margin: 0 }}>No sales in this period.</p></div> : (
        <div className="card">
          <div className="tbl-wrap" tabIndex={0}><table className="tbl"><thead><tr><th>Name</th><th className="num">Pieces</th><th className="num">Amount (before tax)</th></tr></thead><tbody>
            {rows.map((r) => <tr key={r.label}><td>{r.label}</td><td className="num">{r.qty}</td><td className="num">{inr(r.amount)}</td></tr>)}
            <tr><td><strong>Total</strong></td><td className="num">{rows.reduce((a, r) => a + r.qty, 0)}</td><td className="num" data-testid="report-total"><strong>{inr(total)}</strong></td></tr>
          </tbody></table></div>
          <Button variant="ghost" size="sm" onClick={() => downloadCsv(`sales-by-${dim}-${from}-${to}.csv`, [["Name", "Pieces", "Amount"], ...rows.map((r) => [r.label, r.qty, r.amount])])}>Export CSV</Button>
        </div>
      )) : (!stock ? <div className="card" aria-busy="true"><Skeleton h={140} /></div> : stock.length === 0 ? <div className="card"><p style={{ margin: 0 }}>No stock yet.</p></div> : (
        <div className="card">
          <div className="tbl-wrap" tabIndex={0}><table className="tbl"><thead><tr><th>Design</th>{godowns.map((g) => <th key={g.id} className="num">{g.name}</th>)}<th className="num">Total</th></tr></thead><tbody>
            {stock.map((r) => <tr key={r.productId}><td>{r.designNo} {r.name}</td>{godowns.map((g) => <td key={g.id} className="num">{r.byGodown[g.id] ?? 0}</td>)}<td className="num"><strong>{r.total}</strong></td></tr>)}
          </tbody></table></div>
          <Button variant="ghost" size="sm" onClick={() => downloadCsv("stock-summary.csv", [["Design", "Name", ...godowns.map((g) => g.name), "Total"], ...stock.map((r) => [r.designNo, r.name, ...godowns.map((g) => r.byGodown[g.id] ?? 0), r.total])])}>Export CSV</Button>
        </div>
      ))}
    </>
  );
}
