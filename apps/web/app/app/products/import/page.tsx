"use client";
import Link from "next/link";
import { useState } from "react";
import type { ImportResult } from "@dhagabook/shared";
import { parseCsv } from "../../../lib/csv";
import { ApiError, catalog } from "../../../lib/api";
import { ErrorText, Notice } from "../../../components/ui";
import { useSession } from "../../session";

const COLUMNS = ["designNo", "name", "category", "hsn", "tax", "unit", "mrp", "cost", "sizes", "colours"];
const ALIASES: Record<string, string> = { design_no: "designNo", designno: "designNo", design: "designNo", "design no": "designNo", colors: "colours", color: "colours", colour: "colours", size: "sizes" };

export default function ImportPage() {
  const s = useSession();
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string>();

  async function onFile(file: File) {
    setError(undefined); setResult(null);
    const table = parseCsv(await file.text());
    const head = (table[0] ?? []).map((h) => { const k = h.trim().toLowerCase(); return ALIASES[k] ?? COLUMNS.find((c) => c.toLowerCase() === k) ?? k; });
    if (!head.includes("designNo") || !head.includes("name")) return setError("The first row must have the columns designNo and name (and optionally category, hsn, tax, unit, mrp, cost, sizes, colours).");
    const data = table.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? "").trim()]).filter(([, v]) => v !== "")));
    const total: ImportResult = { created: 0, updated: 0, variants: 0, errors: [] };
    setProgress({ done: 0, total: data.length });
    try {
      for (let i = 0; i < data.length; i += 500) {
        const r = await catalog.importRows(s.team.id, data.slice(i, i + 500), i);
        total.created += r.created; total.updated += r.updated; total.variants += r.variants; total.errors.push(...r.errors);
        setProgress({ done: Math.min(i + 500, data.length), total: data.length });
      }
      setResult(total);
    } catch (e) { setError(e instanceof ApiError ? e.message : "Upload stopped. Rows sent so far are saved; run the file again to continue (rows that exist are not duplicated)."); }
    finally { setProgress(null); }
  }
  const template = `data:text/csv;charset=utf-8,${encodeURIComponent(`${COLUMNS.join(",")}\nK-100,Cotton Kurta,Female,6204,GST 5%,Pcs,799,450,"S,M,L","Red,Blue"\n`)}`;
  return (
    <>
      <div className="page-h"><div><p className="muted" style={{ margin: 0 }}><Link href="/app/products">Products</Link></p><h1>Import products</h1></div></div>
      <section className="card">
        <p style={{ marginTop: 0 }}>Upload a CSV file. Category, tax, unit, sizes and colours must match the names in your Settings. Sizes and colours are lists separated by commas. A design that already exists is updated and gets any missing variants.</p>
        <p><a href={template} download="products-template.csv">Download a template</a></p>
        <label className="btn" style={{ cursor: "pointer" }}>Choose CSV file<input type="file" accept=".csv,text/csv" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void onFile(f); }} /></label>
        <ErrorText>{error}</ErrorText>
        {progress && <p role="status">Importing… {progress.done} of {progress.total}</p>}
        {result && (
          <div style={{ marginTop: 16 }}>
            <Notice>{result.created} new, {result.updated} updated, {result.variants} variants added, {result.errors.length} row{result.errors.length === 1 ? "" : "s"} skipped.</Notice>
            {result.errors.length > 0 && <div className="tbl-wrap" tabIndex={0}><table className="tbl"><thead><tr><th>Row</th><th>Problem</th></tr></thead><tbody>{result.errors.slice(0, 200).map((e) => <tr key={`${e.row}-${e.message}`}><td>{e.row + 1}</td><td>{e.message}</td></tr>)}</tbody></table></div>}
          </div>
        )}
      </section>
    </>
  );
}
