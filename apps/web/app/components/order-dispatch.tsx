"use client";
import { useState } from "react";
import type { SalesDoc } from "@dhagabook/shared";
import { ApiError, sales } from "../lib/api";
import { Btn, Card } from "./ds";
import { useSession } from "../app/session";

/** What is ready to send on an order: ordered, already invoiced, free stock; invoice only part of it now and keep the rest open. */
export function OrderDispatch({ d, godownId, onDone }: { d: SalesDoc; godownId: string; onDone: () => void }) {
  const s = useSession();
  const [pick, setPick] = useState<Record<string, string>>({}), [busy, setBusy] = useState(false), [err, setErr] = useState<string>();
  if (d.kind !== "order" || d.status !== "confirmed") return null;
  const pend = (l: SalesDoc["lines"][number]) => Math.max(0, Math.round((l.qty - (l.dispatchedQty ?? 0)) * 1000) / 1000);
  const ready = (l: SalesDoc["lines"][number]) => Math.max(0, Math.min(pend(l), l.availableQty ?? pend(l)));
  const val = (l: SalesDoc["lines"][number]) => pick[l.id] ?? String(ready(l));
  const chosen = d.lines.map((l) => ({ variantId: l.variantId, qty: Number(val(l)) || 0 })).filter((x) => x.qty > 0);
  const go = async () => {
    setBusy(true); setErr(undefined);
    try { await sales.convert(s.team.id, d.id, { godownId, lines: chosen }, crypto.randomUUID()); setPick({}); onDone(); }
    catch (e) { setErr(e instanceof ApiError ? e.message : "Could not make the invoice."); } finally { setBusy(false); }
  };
  return (
    <Card title="Send in parts">
      <div className="sl-rows">
        {d.lines.map((l) => (
          <div className="tr" key={l.id} style={{ gap: 8, alignItems: "center" }}>
            <span style={{ flex: 1 }}>{l.name} {[l.colour, l.size].filter(Boolean).join(" ")}<small className="muted" style={{ display: "block" }}>Ordered {l.qty} · Invoiced {l.dispatchedQty ?? 0} · {pend(l) === 0 ? "Done" : (l.availableQty ?? 0) >= pend(l) ? "Ready now" : `Short: ${Math.max(0, l.availableQty ?? 0)} free`}</small></span>
            {pend(l) > 0 && <input aria-label={`Send now: ${l.name}`} type="number" min={0} max={pend(l)} step="any" style={{ width: 90 }} value={val(l)} onChange={(e) => setPick({ ...pick, [l.id]: e.target.value })} />}
          </div>
        ))}
      </div>
      {err && <p className="err" role="alert">{err}</p>}
      {s.can("sales", "create") && <Btn busy={busy} disabled={!godownId || chosen.length === 0} onClick={() => void go()}>Invoice these quantities</Btn>}
    </Card>
  );
}
