"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { ChallanCover, PartyContext, SalesDoc, ShipTo } from "@dhagabook/shared";
import { Btn, Card, Input, PageHead, Sel } from "../../../components/ds";
import { ApiError, challans, parties, sales } from "../../../lib/api";
import { DeliverTo, shipToMissing } from "../../../components/deliver-to";
import { useSession } from "../../session";
import { Err } from "../../_ext/ui";

/** A challan is made from a sales order or invoice: the goods are copied, you choose how much goes in this delivery. */
export default function NewChallan() {
  const s = useSession(), r = useRouter(), doc = useSearchParams().get("doc");
  const [d, setD] = useState<SalesDoc | null>(null), [qty, setQty] = useState<Record<string, string>>({}), [pcs, setPcs] = useState<Record<string, string>>({});
  const [f, setF] = useState({ transporterId: "", lrNo: "", vehicleNo: "", reason: "Supply of goods", note: "" });
  const [cover, setCover] = useState<ChallanCover>({ rows: [], left: {} }), [trans, setTrans] = useState<{ id: string; name: string }[]>([]), [err, setErr] = useState<string>(), [busy, setBusy] = useState(false);
  const [ship, setShip] = useState<ShipTo | null>(null), [ctx, setCtx] = useState<PartyContext | null>(null);
  useEffect(() => {
    if (!doc) return;
    // The quantity offered is what no earlier challan of these goods has taken, whether or not it is invoiced already.
    void Promise.all([sales.get(s.team.id, doc), challans.forDoc(s.team.id, doc)]).then(([x, c]) => { setCover(c); setD(x); setShip(x.shipTo ?? null); void sales.context(s.team.id, "invoice", x.partyId).then(setCtx, () => undefined); setF((o) => ({ ...o, transporterId: x.transporterId ?? "", lrNo: x.lrNo ?? "", vehicleNo: x.vehicleNo ?? "" })); }, (e) => setErr(e instanceof ApiError ? e.message : "Could not load."));
    void parties.list(s.team.id, { kind: "transporter" }).then((p) => setTrans(p.items), () => undefined);
  }, [doc, s.team.id]);
  if (!doc) return <Card><p>Open a sales order or invoice and choose Make delivery challan.</p></Card>;
  const val = (l: SalesDoc["lines"][number]) => qty[l.id] ?? String(cover.left[l.id] ?? l.qty);
  const taken = (l: SalesDoc["lines"][number]) => Math.round((l.qty - (cover.left[l.id] ?? l.qty)) * 1000) / 1000;
  const allSent = cover.rows.length > 0 && Object.values(cover.left).every((n) => n <= 0);
  const lines = (d?.lines ?? []).map((l) => ({ variantId: l.variantId, qty: Number(val(l)) || 0, pieces: pcs[l.id] ?? "" })).filter((l) => l.qty > 0);
  const save = async () => {
    if (!d) return; if (shipToMissing(ship)) return setErr("Write the delivery address, or choose one from the list."); setBusy(true); setErr(undefined);
    try { const c = await challans.create(s.team.id, { partyId: d.partyId, docId: d.id, transporterId: f.transporterId || null, lrNo: f.lrNo, vehicleNo: f.vehicleNo, reason: f.reason, note: f.note, shipTo: ship, lines }); r.push(`/app/challans/${c.id}`); }
    catch (e) { setErr(e instanceof ApiError ? e.message : "Could not save."); setBusy(false); }
  };
  return (
    <>
      <PageHead title="New delivery challan" sub={d ? `For ${d.partyName}, against ${d.number}. A challan does not change stock or accounts.` : ""} crumbs={[{ href: "/app/challans", label: "Delivery challans" }]}>{null}</PageHead>
      <Err>{err}</Err>
      {d && allSent && <Card><p style={{ margin: 0 }}>All the goods on {d.number} are already on a delivery challan.</p><div className="sl-rows">{cover.rows.map((c) => <div className="tr" key={c.id}><span>Delivery challan</span><Link href={`/app/challans/${c.id}`}>{c.number}</Link></div>)}</div></Card>}
      {d && !allSent && (
        <Card>
          <div className="sl-rows">
            {d.lines.map((l) => (
              <div className="tr" key={l.id} style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <span style={{ flex: "1 1 160px" }}>{l.name} {[l.colour, l.size].filter(Boolean).join(" ")}<small className="muted" style={{ display: "block" }}>On the document {l.qty}{taken(l) > 0 ? ` · already on a challan ${taken(l)}` : ""}</small></span>
                <input aria-label={`Quantity: ${l.name}`} type="number" min={0} step="any" className="numbox" value={val(l)} onChange={(e) => setQty({ ...qty, [l.id]: e.target.value })} />
                <input aria-label={`Thaan numbers: ${l.name}`} placeholder="Thaan numbers" className="numbox" style={{ width: 140, textAlign: "left" }} value={pcs[l.id] ?? ""} onChange={(e) => setPcs({ ...pcs, [l.id]: e.target.value })} />
              </div>
            ))}
          </div>
          <div className="fgrid" style={{ marginTop: 12 }}>
            <DeliverTo ctx={ctx} value={ship} onChange={setShip} />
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
