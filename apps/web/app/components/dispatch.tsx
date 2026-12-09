"use client";
import { useEffect, useState } from "react";
import type { BundleInfo, SalesDoc } from "@dhagabook/shared";
import { ApiError, sales, stock } from "../lib/api";
import { Barcode } from "./barcode";
import { Btn, Card } from "./ds";
import { ScanCount } from "./scan-count";
import { useSession } from "../app/session";

/** Packing, then delivery, of a confirmed order, counted by scanning pieces, bundles and packages. Sealing a package gives it one barcode for the delivery scan. */
export function Dispatch({ d, onSaved }: { d: SalesDoc; onSaved: (n: SalesDoc) => void }) {
  const s = useSession();
  const allPacked = d.lines.every((l) => l.packed >= l.qty);
  const [stage, setStage] = useState<"pack" | "deliver">(allPacked ? "deliver" : "pack");
  const init = (st: "pack" | "deliver") => Object.fromEntries(d.lines.map((l) => [l.variantId, st === "pack" ? l.packed : l.delivered]));
  const [counts, setCounts] = useState<Record<string, number>>(init(stage));
  const [busy, setBusy] = useState(false), [err, setErr] = useState<string>();
  const [bundles, setBundles] = useState<BundleInfo[]>([]);
  useEffect(() => { void stock.bundles(s.team.id).then((b) => setBundles(b.filter((x) => !x.archived)), () => undefined); }, [s.team.id]);
  const lines = d.lines.map((l) => ({ variantId: l.variantId, sku: l.sku, name: l.name, sub: [l.colour, l.size].filter(Boolean).join(" · "), designNo: l.designNo, size: l.size, colour: l.colour, max: stage === "pack" ? l.qty : l.packed }));
  const pick = (st: "pack" | "deliver") => { setStage(st); setCounts(init(st)); setErr(undefined); };
  const run = async (f: () => Promise<SalesDoc>) => {
    setBusy(true); setErr(undefined);
    try { onSaved(await f()); } catch (e) { setErr(e instanceof ApiError ? e.message : "Could not reach the server. Press the button again."); } finally { setBusy(false); }
  };
  const save = () => run(() => sales.scan(s.team.id, d.id, stage, Object.entries(counts).map(([variantId, qty]) => ({ variantId, qty }))));
  const unpackaged = d.lines.some((l) => l.packed > (d.packages ?? []).reduce((a, p) => a + (p.items.find((i) => i.variantId === l.variantId)?.qty ?? 0), 0));
  return (
    <>
      <Card title={stage === "pack" ? "Packing: scan each piece" : "Delivery: scan each package or piece"}>
        <div className="stack" style={{ gap: 10 }}>
          <div className="sl-bar">
            <Btn kind={stage === "pack" ? "primary" : "secondary"} onClick={() => pick("pack")}>Packing</Btn>
            <Btn kind={stage === "deliver" ? "primary" : "secondary"} disabled={!d.lines.some((l) => l.packed > 0)} onClick={() => pick("deliver")}>Delivery</Btn>
          </div>
          {err && <p className="err" role="alert">{err}</p>}
          <ScanCount key={`${stage}-${d.fulfil}`} lines={lines} counts={counts} setCounts={setCounts} noun="order" label={stage === "pack" ? "Scan to pack" : "Scan to deliver"} packages={stage === "deliver" ? d.packages : undefined} bundles={bundles} />
          <div className="sl-bar">
            <Btn busy={busy} onClick={() => void save()}>{stage === "pack" ? "Save packing" : "Save delivery"}</Btn>
            {stage === "pack" && <Btn kind="secondary" busy={busy} onClick={() => void run(() => sales.makePackage(s.team.id, d.id, true))}>Pack everything, one barcode</Btn>}
            {stage === "pack" && unpackaged && <Btn kind="secondary" busy={busy} onClick={() => void run(() => sales.makePackage(s.team.id, d.id))}>Seal packed pieces, make barcode</Btn>}
          </div>
        </div>
      </Card>
      {(d.packages ?? []).length > 0 && (
        <Card title="Package barcodes">
          <div className="stack" style={{ gap: 12 }}>
            {d.packages.map((p) => (
              <div key={p.id} className="stack" style={{ gap: 6 }}>
                <Barcode value={p.code} />
                <span className="muted">{p.items.map((i) => { const l = d.lines.find((x) => x.variantId === i.variantId); return `${l?.name ?? ""} ${[l?.colour, l?.size].filter(Boolean).join(" ")} × ${i.qty}`; }).join(" · ")}</span>
              </div>))}
            <Btn kind="secondary" icon="print" onClick={() => window.print()}>Print barcodes</Btn>
          </div>
        </Card>)}
    </>
  );
}
