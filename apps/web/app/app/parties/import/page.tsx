"use client";
import Link from "next/link";
import { useState } from "react";
import type { ImportResult } from "@dhagabook/shared";
import { parseCsv } from "../../../lib/csv";
import { ApiError, parties } from "../../../lib/api";
import { ErrorText, Notice } from "../../../components/ui";
import { useSession } from "../../session";

const COLUMNS = ["name", "kind", "phone", "email", "gstin", "address", "city", "pincode", "creditDays", "openingAmount", "openingType", "openingDate", "book"];
const ALIASES: Record<string, string> = { "credit days": "creditDays", credit_days: "creditDays", "opening amount": "openingAmount", opening_amount: "openingAmount", "opening type": "openingType", opening_type: "openingType", "opening date": "openingDate", opening_date: "openingDate", type: "kind" };

export default function ImportParties() {
  const s = useSession();
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState<{ name: string; head: string[]; data: Record<string, string>[] } | null>(null);
  async function onFile(file: File) {
    setError(undefined); setResult(null);
    if (/\.xlsx?$/i.test(file.name)) return setError("This is an Excel file. In Excel choose File, Save As, CSV (Comma delimited), then upload that file.");
    const table = parseCsv(await file.text());
    const head = (table[0] ?? []).map((h) => { const k = h.trim().toLowerCase(); return ALIASES[k] ?? COLUMNS.find((c) => c.toLowerCase() === k) ?? k; });
    if (!head.includes("name")) return setError("The first row must have a name column.");
    const data = table.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? "").trim()]).filter(([, v]) => v !== "")));
    if (!data.length) return setError("The file has no rows below the heading.");
    setPending({ name: file.name, head, data });
  }
  async function run(data: Record<string, string>[]) {
    setError(undefined); setPending(null);
    const total: ImportResult = { created: 0, updated: 0, variants: 0, errors: [] };
    setProgress({ done: 0, total: data.length });
    try {
      for (let i = 0; i < data.length; i += 500) {
        const r = await parties.importRows(s.team.id, data.slice(i, i + 500), i);
        total.created += r.created; total.updated += r.updated; total.variants += r.variants; total.errors.push(...r.errors);
        setProgress({ done: Math.min(i + 500, data.length), total: data.length });
      }
      setResult(total);
    } catch (e) { setError(e instanceof ApiError ? e.message : "Upload stopped. Rows sent so far are saved."); }
    finally { setProgress(null); }
  }
  const template = `data:text/csv;charset=utf-8,${encodeURIComponent(`${COLUMNS.join(",")}\nRaj Textiles,customer,9876543210,,,Ring Road,Surat,395002,30,25000,receivable,2026-03-31,gst\n`)}`;
  return (
    <>
      <div className="page-h"><div><p className="muted" style={{ margin: 0 }}><Link href="/app/customers">Customers</Link></p><h1>Import parties</h1></div></div>
      <section className="card">
        <p style={{ marginTop: 0 }}>Upload a CSV file. Add openingAmount, openingType (receivable or payable), openingDate{s.team.ch ? " and book (gst or ch)" : ""} to load old dues at the same time. Kind can list several types separated by a space or comma, for example "customer supplier".</p>
        <p><a href={template} download="parties-template.csv">Download a template</a></p>
        <label className="btn" style={{ cursor: "pointer" }}>Choose CSV file<input type="file" accept=".csv,.txt,text/csv,text/plain,application/vnd.ms-excel" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void onFile(f); }} /></label>
        <ErrorText>{error}</ErrorText>
        {pending && (
          <div style={{ marginTop: 16 }}>
            <p><b>{pending.name}</b>: {pending.data.length} row{pending.data.length === 1 ? "" : "s"} found. Nothing is saved yet. Check the first rows, then import.</p>
            <div className="tbl-wrap" tabIndex={0}><table className="tbl"><thead><tr>{pending.head.map((h) => <th key={h}>{h}</th>)}</tr></thead><tbody>{pending.data.slice(0, 5).map((r, i) => <tr key={i}>{pending.head.map((h) => <td key={h}>{r[h] ?? ""}</td>)}</tr>)}</tbody></table></div>
            <div className="flex" style={{ marginTop: 12 }}><button type="button" className="btn" onClick={() => void run(pending.data)}>Import {pending.data.length} {pending.data.length === 1 ? "party" : "parties"}</button><button type="button" className="btn secondary" onClick={() => setPending(null)}>Cancel</button></div>
          </div>
        )}
        {progress && <p role="status">Importing… {progress.done} of {progress.total}</p>}
        {result && (
          <div style={{ marginTop: 16 }}>
            <Notice>{result.created} new, {result.updated} updated, {result.variants} opening bills added, {result.errors.length} row{result.errors.length === 1 ? "" : "s"} skipped.</Notice>
            {result.errors.length > 0 && <p><a download="skipped-rows.csv" href={`data:text/csv;charset=utf-8,${encodeURIComponent("row,problem\n" + result.errors.map((e) => `${e.row + 1},"${e.message.replace(/"/g, '""')}"`).join("\n"))}`}>Download skipped rows</a></p>}
            {result.errors.length > 0 && <div className="tbl-wrap" tabIndex={0}><table className="tbl"><thead><tr><th>Row</th><th>Problem</th></tr></thead><tbody>{result.errors.slice(0, 200).map((e) => <tr key={`${e.row}-${e.message}`}><td>{e.row + 1}</td><td>{e.message}</td></tr>)}</tbody></table></div>}
          </div>
        )}
      </section>
    </>
  );
}
