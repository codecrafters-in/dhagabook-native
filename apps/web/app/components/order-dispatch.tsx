"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { PartyContext, SalesDoc, ShipTo } from "@dhagabook/shared";
import { ApiError, sales } from "../lib/api";
import { Btn, Card } from "./ds";
import { DeliverTo, shipToMissing } from "./deliver-to";
import { useSession } from "../app/session";

/** What is ready to send on an order: ordered, already invoiced, free stock; invoice only part of it now and keep the rest open. */
export function OrderDispatch({ d, godownId, onDone }: { d: SalesDoc; godownId: string; onDone: () => void }) {
  const s = useSession();
  const [pick, setPick] = useState<Record<string, string>>({}), [busy, setBusy] = useState(false), [err, setErr] = useState<string>();
  // Each part can go to its own place. It starts at the address of the order.
  const [ship, setShip] = useState<ShipTo | null>(d.shipTo ?? null), [ctx, setCtx] = useState<PartyContext | null>(null);
  useEffect(() => { setShip(d.shipTo ?? null); }, [d.shipTo]);
  const open = d.kind === "order" && d.status === "confirmed";
  useEffect(() => { if (open) void sales.context(s.team.id, "invoice", d.partyId).then(setCtx, () => undefined); }, [open, s.team.id, d.partyId]);
  const parts = d.kind === "order" ? d.related.filter((x) => x.kind === "invoice" && x.book === "gst" && x.status !== "cancelled") : [];
  const sent = parts.length > 0 && <div className="sl-rows" aria-label="Parts already sent">{parts.map((x) => <div className="tr" key={x.id}><Link href={`/app/invoices/${x.id}`}>{x.number}</Link><span style={{ textAlign: "right" }}>{x.deliver || "Main address"}</span></div>)}</div>;
  if (!open) return sent ? <Card title="Sent to">{sent}</Card> : null;
  const pend = (l: SalesDoc["lines"][number]) => Math.max(0, Math.round((l.qty - (l.dispatchedQty ?? 0)) * 1000) / 1000);
  const ready = (l: SalesDoc["lines"][number]) => Math.max(0, Math.min(pend(l), l.availableQty ?? pend(l)));
  const val = (l: SalesDoc["lines"][number]) => pick[l.id] ?? String(ready(l));
  const chosen = d.lines.map((l) => ({ variantId: l.variantId, qty: Number(val(l)) || 0 })).filter((x) => x.qty > 0);
  const go = async () => {
    if (shipToMissing(ship)) return setErr("Write the delivery address, or choose one from the list.");
    setBusy(true); setErr(undefined);
    try { await sales.convert(s.team.id, d.id, { godownId, lines: chosen, shipTo: ship }, crypto.randomUUID()); setPick({}); onDone(); }
    catch (e) { setErr(e instanceof ApiError ? e.message : "Could not make the invoice."); } finally { setBusy(false); }
  };
  return (
    <Card title="Send in parts" sub="Choose how much goes now and where. The rest stays on the order.">
      {sent}
      <div className="sl-rows">
        {d.lines.map((l) => (
          <div className="tr" key={l.id} style={{ gap: 8, alignItems: "center" }}>
            <span style={{ flex: 1 }}>{l.name} {[l.colour, l.size].filter(Boolean).join(" ")}<small className="muted" style={{ display: "block" }}>Ordered {l.qty} · Invoiced {l.dispatchedQty ?? 0} · {pend(l) === 0 ? "Done" : (l.availableQty ?? 0) >= pend(l) ? "Ready now" : `Short: ${Math.max(0, l.availableQty ?? 0)} free`}</small></span>
            {pend(l) > 0 && <input aria-label={`Send now: ${l.name}`} type="number" min={0} max={pend(l)} step="any" className="numbox" value={val(l)} onChange={(e) => setPick({ ...pick, [l.id]: e.target.value })} />}
          </div>
        ))}
      </div>
      {s.can("sales", "create") && <DeliverTo ctx={ctx} value={ship} onChange={setShip} label="Deliver this part to" />}
      {err && <p className="err" role="alert">{err}</p>}
      {s.can("sales", "create") && <Btn busy={busy} disabled={!godownId || chosen.length === 0} onClick={() => void go()}>Invoice these quantities</Btn>}
    </Card>
  );
}
