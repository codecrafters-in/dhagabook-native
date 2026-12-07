"use client";
import { useSearchParams } from "next/navigation";
import JsBarcode from "jsbarcode";
import QRCode from "qrcode";
import { Suspense, useEffect, useRef, useState } from "react";
import { catalog, type LabelRow } from "../../../lib/api";
import { Button, ErrorText, Select } from "../../../components/ui";
import { useSession } from "../../session";

function Qr({ code }: { code: string }) {
  const [svg, setSvg] = useState("");
  useEffect(() => { void QRCode.toString(code, { type: "svg", margin: 0, width: 80 }).then(setSvg); }, [code]);
  return <div style={{ width: "16mm", height: "16mm" }} role="img" aria-label={`QR code ${code}`} dangerouslySetInnerHTML={{ __html: svg }} />;
}

function Barcode({ code }: { code: string }) {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => { if (ref.current) JsBarcode(ref.current, code, { format: "EAN13", height: 28, fontSize: 10, margin: 0, width: 1.4 }); }, [code]);
  return <svg ref={ref} aria-label={`Barcode ${code}`} role="img" />;
}

function Labels() {
  const s = useSession();
  const ids = (useSearchParams().get("ids") ?? "").split(",").filter(Boolean);
  const [rows, setRows] = useState<LabelRow[] | null>(null);
  const [lists, setLists] = useState<{ id: string; name: string }[]>([]);
  const [code, setCode] = useState<"barcode" | "qr">("barcode");
  const [pl, setPl] = useState(""), [kind, setKind] = useState<"piece" | "bundle">("piece"), [copies, setCopies] = useState(1);
  const [error, setError] = useState<string>();
  useEffect(() => { void catalog.pricelists(s.team.id).then(setLists); }, [s.team.id]);
  useEffect(() => { catalog.labels(s.team.id, ids, pl || undefined).then(setRows, () => setError("Could not load labels.")); }, [s.team.id, ids.join(","), pl]);
  const all = (rows ?? []).flatMap((r) => Array.from({ length: copies }, () => r));
  return (
    <>
      <div className="page-h"><h1>Print labels</h1><Button onClick={() => window.print()} disabled={!all.length}>Print {all.length} label{all.length === 1 ? "" : "s"}</Button></div>
      <div className="card inline" style={{ marginBottom: 16 }}>
        <Select label="Label size" value={kind} onChange={(e) => setKind(e.target.value as "piece" | "bundle")}><option value="piece">Piece 38 × 38 mm</option><option value="bundle">Bundle 75 × 50 mm</option></Select>
        <Select label="Code" value={code} onChange={(e) => setCode(e.target.value as "barcode" | "qr")}><option value="barcode">Barcode (EAN-13)</option><option value="qr">QR code</option></Select>
        <Select label="Price list" value={pl} onChange={(e) => setPl(e.target.value)}><option value="">MRP</option>{lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select>
        <label className="field">Copies each<input type="number" min={1} max={50} value={copies} onChange={(e) => setCopies(Math.max(1, Math.min(50, Number(e.target.value) || 1)))} style={{ width: 90 }} /></label>
      </div>
      <ErrorText>{error}</ErrorText>
      <div className="labels" data-testid="labels">
        {all.map((l, i) => (
          <div key={`${l.variantId}-${i}`} className={`label ${kind}`}>
            <div className="t">{l.designNo} {l.name}</div>
            <div>{l.size}{l.colour ? ` · ${l.colour}` : ""}</div>
            {code === "qr" ? <Qr code={l.ean13} /> : <Barcode code={l.ean13} />}
            <div style={{ display: "flex", justifyContent: "space-between" }}><b>₹{l.price}</b><span>{l.priceCode}</span></div>
          </div>
        ))}
      </div>
    </>
  );
}
export default function LabelsPage() { return <Suspense><Labels /></Suspense>; }
