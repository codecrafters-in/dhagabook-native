"use client";
import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { SalesDoc } from "@dhagabook/shared";
import { Btn, Card, Input, PageHead, Sel } from "../../../components/ds";
import { ApiError, challans, parties, sales } from "../../../lib/api";
import { useSession } from "../../session";
import { Err } from "../../_ext/ui";

/** A challan is made from a sales order or invoice: the goods are copied, you choose how much goes in this delivery. */
export default function NewChallan() {
  const s = useSession(), r = useRouter(), doc = useSearchParams().get("doc");
  const [d, setD] = useState<SalesDoc | null>(null), [qty, setQty] = useState<Record<string, string>>({}), [pcs, setPcs] = useState<Record<string, string>>({});
  const [f, setF] = useState({ transporterId: "", lrNo: "", vehicleNo: "", reason: "Supply of goods", note: "" });
  const [sent, setSent] = useState<Record<string, number>>({}), [trans, setTrans] = useState<{ id: string; name: string }[]>([]), [err, setErr] = useState<string>(), [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!doc) return;
    // Goods already on earlier challans of this document are taken off the suggested quantity.
    const earlier = challans.forDoc(s.team.id, doc).then((l) => Promise.all(l.map((c) => challans.get(s.team.id, c.id)))).catch(() => []);
    void Promise.all([sales.get(s.team.id, doc), earlier]).then(([x, made]) => {
      const pool: Record<string, number> = {}, by: Record<string, number> = {};
      for (const l of made.flatMap((c) => c.lines)) pool[l.variantId] = (pool[l.variantId] ?? 0) + l.qty;
      for (const l of x.lines) { const n = Math.min(l.qty, pool[l.variantId] ?? 0); by[l.id] = n; pool[l.variantId] = (pool[l.variantId] ?? 0) - n; }
      setSent(by); setD(x); setF((o) => ({ ...o, transporterId: x.transporterId ?? "", lrNo: x.lrNo ?? "", vehicleNo: x.vehicleNo ?? "" })); }, (e) => setErr(e instanceof ApiError ? e.message : "Could not load."));
    void parties.list(s.team.id, { kind: "transporter" }).then((p) => setTrans(p.items), () => undefined);
  }, [doc, s.team.id]);
  if (!doc) return <Card><p>Open a sales order or invoice and choose Make delivery challan.</p></Card>;
  const val = (l: SalesDoc["lines"][number]) => qty[l.id] ?? String(Math.max(0, Math.round((l.qty - Math.max(l.dispatchedQty ?? 0, sent[l.id] ?? 0)) * 1000) / 1000));
  const lines = (d?.lines ?? []).map((l) => ({ variantId: l.variantId, qty: Number(val(l)) || 0, pieces: pcs[l.id] ?? "" })).filter((l) => l.qty > 0);
  const save = async () => {
    if (!d) return; setBusy(true); setErr(undefined);
    try { const c = await challans.create(s.team.id, { partyId: d.partyId, docId: d.id, transporterId: f.transporterId || null, lrNo: f.lrNo, vehicleNo: f.vehicleNo, reason: f.reason, note: f.note, lines }); r.push(`/app/challans/${c.id}`); }
    catch (e) { setErr(e instanceof ApiError ? e.message : "Could not save."); setBusy(false); }
  };
  return (
    <>
      <PageHead title="New delivery challan" sub={d ? `For ${d.partyName}, against ${d.number}. A challan does not change stock or accounts.` : ""} crumbs={[{ href: "/app/challans", label: "Delivery challans" }]}>{null}</PageHead>
      <Err>{err}</Err>
      {d && (
        <Card>
          <div className="sl-rows">
            {d.lines.map((l) => (
              <div className="tr" key={l.id} style={{ gap: 8, alignItems: "center" }}>
                <span style={{ flex: 1 }}>{l.name} {[l.colour, l.size].filter(Boolean).join(" ")}<small className="muted" style={{ display: "block" }}>On the document {l.qty}{sent[l.id] ? ` · already on a challan ${sent[l.id]}` : ""}</small></span>
                <input aria-label={`Quantity: ${l.name}`} type="number" min={0} step="any" style={{ width: 90 }} value={val(l)} onChange={(e) => setQty({ ...qty, [l.id]: e.target.value })} />
                <input aria-label={`Thaan numbers: ${l.name}`} placeholder="Thaan numbers" style={{ width: 140 }} value={pcs[l.id] ?? ""} onChange={(e) => setPcs({ ...pcs, [l.id]: e.target.value })} />
              </div>
            ))}
          </div>
          <div className="fgrid" style={{ marginTop: 12 }}>
            <Sel label="Transporter" value={f.transporterId} onChange={(e) => setF({ ...f, transporterId: e.target.value })}><option value="">None</option>{trans.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Sel>
            <Input label="LR number" value={f.lrNo} maxLength={40} onChange={(e) => setF({ ...f, lrNo: e.target.value })} />
            <Input label="Vehicle number" value={f.vehicleNo} maxLength={20} onChange={(e) => setF({ ...f, vehicleNo: e.target.value.toUpperCase() })} />
            <Input label="Reason" value={f.reason} maxLength={60} onChange={(e) => setF({ ...f, reason: e.target.value })} />
            <Input label="Note" value={f.note} maxLength={300} onChange={(e) => setF({ ...f, note: e.target.value })} />
          </div>
          <div style={{ marginTop: 12 }}><Btn busy={busy} disabled={lines.length === 0} onClick={() => void save()}>Make challan</Btn></div>
        </Card>
      )}
    </>
  );
}
