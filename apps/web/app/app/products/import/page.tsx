"use client";
import { useRef, useState } from "react";
import type { ImportResult } from "@dhagabook/shared";
import { parseCsv } from "../../../lib/csv";
import { ApiError, catalog } from "../../../lib/api";
import { Btn, Card, PageHead, Tbl } from "../../../components/ds";
import { ErrorText, Notice } from "../../../components/ui";
import { useSession } from "../../session";

const COLUMNS = ["designNo", "name", "category", "hsn", "tax", "unit", "mrp", "wholesale", "cost", "lowest", "sizes", "colours"];
const ALIASES: Record<string, string> = { design_no: "designNo", designno: "designNo", design: "designNo", "design no": "designNo", code: "designNo", "product code": "designNo", retail: "mrp", colors: "colours", color: "colours", colour: "colours", size: "sizes", widths: "sizes", width: "sizes", "purchase cost": "cost", "lowest allowed": "lowest" };

/** Product import: reads a CSV (Excel can save any sheet as CSV), sends it in chunks of 500 and lists the rows that failed. */
export default function ImportPage() {
  const s = useSession();
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string>();
  const [over, setOver] = useState(false);
  const [pending, setPending] = useState<{ name: string; data: Record<string, string>[] } | null>(null);
  const input = useRef<HTMLInputElement>(null);

  async function onFile(file: File) {
    setError(undefined); setResult(null);
    if (/\.xlsx?$/i.test(file.name)) return setError("This is an Excel file. In Excel choose File, Save As, CSV (Comma delimited), then upload that file.");
    const table = parseCsv(await file.text());
    const head = (table[0] ?? []).map((h) => { const k = h.trim().toLowerCase(); return ALIASES[k] ?? COLUMNS.find((c) => c.toLowerCase() === k) ?? k; });
    if (!head.includes("designNo") || !head.includes("name")) return setError("The first row must have the columns designNo and name (and optionally category, hsn, tax, unit, mrp, wholesale, cost, lowest, sizes, colours).");
    const data = table.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? "").trim()]).filter(([, v]) => v !== "")));
    setPending({ name: file.name, data });
  }
  async function startImport() {
    if (!pending) return;
    const data = pending.data;
    setPending(null);
    const total: ImportResult = { created: 0, updated: 0, variants: 0, errors: [], madeMasters: [] };
    setProgress({ done: 0, total: data.length });
    try {
      for (let i = 0; i < data.length; i += 500) {
        const r = await catalog.importRows(s.team.id, data.slice(i, i + 500), i);
        total.created += r.created; total.updated += r.updated; total.variants += r.variants; total.errors.push(...r.errors); total.madeMasters = [...(total.madeMasters ?? []), ...(r.madeMasters ?? [])];
        setProgress({ done: Math.min(i + 500, data.length), total: data.length });
      }
      setResult(total);
    } catch (e) { setError(e instanceof ApiError ? e.message : "Upload stopped. Rows sent so far are saved; run the file again to continue (rows that exist are not duplicated)."); }
    finally { setProgress(null); }
  }
  const template = `data:text/csv;charset=utf-8,${encodeURIComponent(`${COLUMNS.join(",")}\nCP-1042,Cotton Poplin Dobby,Cotton,5208,GST 5%,Meter,165,148,118,130,"44 inch,58 inch","Indigo,Sky blue"\n`)}`;
  return (
    <>
      <PageHead crumbs={[{ href: "/app/products", label: "Products" }]} title="Import from Excel" sub="Bring your products in. Save your Excel sheet as CSV first." />
      <Card title="Import from Excel">
        <div className="drop" data-over={over || undefined} role="button" tabIndex={0}
          onClick={() => input.current?.click()} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); input.current?.click(); } }}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) void onFile(f); }}>
          Drop Excel file here
        </div>
        <input ref={input} type="file" accept=".csv,.txt,text/csv,text/plain,application/vnd.ms-excel" hidden aria-label="Import file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void onFile(f); }} />
        <div className="mrow"><strong>Products and stock</strong><a className="btn secondary" href={template} download="products-template.csv">Download sample</a></div>
        <p className="mnote">Categories, units, widths and colors that are not in Settings yet are added for you, so check your spelling (Cotton and Cotten would be two categories). Widths and colors are lists separated by commas. A product with no width gets "Free size". A product that already exists is updated and gets any missing colors and widths.</p>
        <ErrorText>{error}</ErrorText>
        {pending && (
          <>
            <Notice>{pending.name}: {pending.data.length} product row{pending.data.length === 1 ? "" : "s"} found. Nothing is saved until you press Import. The first rows are shown below.</Notice>
            <Tbl min={420} head={[{ label: "Code" }, { label: "Name" }, { label: "Category" }, { label: "Unit" }, { label: "Widths" }, { label: "Colors" }]}>{pending.data.slice(0, 8).map((r, i) => <tr key={i}><td>{r.designNo}</td><td>{r.name}</td><td>{r.category}</td><td>{r.unit}</td><td>{r.sizes}</td><td>{r.colours}</td></tr>)}</Tbl>
            <div className="ph-a"><Btn onClick={() => void startImport()}>Import {pending.data.length} rows</Btn><Btn kind="secondary" onClick={() => setPending(null)}>Choose another file</Btn></div>
          </>
        )}
        {progress && <p role="status" style={{ margin: 0 }}>Importing… {progress.done} of {progress.total}</p>}
        {result && (
          <>
            <Notice>{result.created} new, {result.updated} updated, {result.variants} variants added, {result.errors.length} row{result.errors.length === 1 ? "" : "s"} skipped.{result.madeMasters?.length ? ` Added to your lists: ${result.madeMasters.join(", ")}.` : ""}</Notice>
            {result.errors.length > 0 && <Tbl min={420} head={[{ label: "Row", w: 80 }, { label: "Problem" }]}>{result.errors.slice(0, 200).map((e) => <tr key={`${e.row}-${e.message}`}><td>{e.row + 1}</td><td>{e.message}</td></tr>)}</Tbl>}
            <div className="ph-a"><Btn kind="secondary" onClick={() => setResult(null)}>Import another file</Btn></div>
          </>
        )}
      </Card>
    </>
  );
}
