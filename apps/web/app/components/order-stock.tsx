"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { OrderStock as Stock } from "@dhagabook/shared";
import { Btn, Card, Chip } from "./ds";
import { production } from "../lib/ext-api";
import { ApiError } from "../lib/api";

const TONE: Record<string, "blue" | "yellow" | "green"> = { planned: "blue", in_progress: "yellow", done: "green" };
const LABEL: Record<string, string> = { planned: "Planned", in_progress: "Making", done: "Done" };

/** On a confirmed sales order: what stock holds for each item, what is short, and what is already being made for it. One button sends the short items to production. */
export function OrderStock({ tid, orderId, canMake, onChange }: { tid: string; orderId: string; canMake: boolean; onChange?: () => void }) {
  const [d, setD] = useState<Stock | null>(null), [busy, setBusy] = useState(false), [stepping, setStep] = useState<string | null>(null), [res, setRes] = useState<{ noVendor: string[]; pos: string[] }>(), [err, setErr] = useState<string>();
  const load = useCallback(() => { void production.orderStock(tid, orderId).then(setD, () => setD(null)); }, [tid, orderId]);
  useEffect(load, [load]);
  if (!d || d.lines.length === 0) return null;
  const plans = d.lines.flatMap((l) => l.plans), toMake = d.lines.filter((l) => l.toMake > 0), short = d.lines.filter((l) => l.short > 0);
  const step = async (id: string, status: "in_progress" | "done") => {
    if (status === "in_progress" && !window.confirm("Start making? The materials are taken out of stock now.")) return;
    setStep(id); setErr(undefined);
    try { await production.setPlan(tid, id, { status }); load(); onChange?.(); } catch (e) { setErr(e instanceof ApiError ? e.message : "Could not update the production order."); } finally { setStep(null); }
  };
  const go = async () => { setBusy(true); setErr(undefined); try { const r = await production.makeForOrder(tid, orderId); setRes({ noVendor: r.noVendor, pos: r.purchaseOrders.map((o) => o.number) }); load(); onChange?.(); } catch (e) { setErr(e instanceof ApiError ? e.message : "Could not start production."); } finally { setBusy(false); } };
  return (
    <Card title="Stock for this order" sub={short.length === 0 ? "Everything is in stock. You can invoice and deliver." : "Some items are not in stock. Send them to production, then invoice when they are ready."}>
      <div className="sl-rows">
        {d.lines.map((l) => (
          <div className="tr" key={l.variantId} style={{ alignItems: "flex-start", gap: 8 }}>
            <span><b>{l.label}</b><span className="sub" style={{ display: "block" }}>Needs {l.pending} · in stock {l.inStock}</span>
              {l.plans.map((p) => (
                <span key={p.id} className="sub" style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginTop: 4 }}>
                  <Link href={`/app/production-plan/${p.id}`} className="lnk">{p.number}</Link>: {p.qty} <Chip tone={TONE[p.status] ?? "blue"}>{LABEL[p.status] ?? p.status}</Chip>
                  {canMake && p.status === "planned" && <Btn kind="secondary" busy={stepping === p.id} onClick={() => void step(p.id, "in_progress")}>Start making</Btn>}
                  {canMake && p.status === "in_progress" && <Btn kind="secondary" busy={stepping === p.id} onClick={() => void step(p.id, "done")}>Mark done</Btn>}
                </span>))}
            </span>
            <strong>{l.short <= 0 ? <Chip tone="green">In stock</Chip> : l.toMake <= 0 ? <Chip tone="yellow">Being made</Chip> : <Chip tone="red">Short {l.short}</Chip>}</strong>
          </div>
        ))}
      </div>
      {err && <p className="err" role="alert">{err}</p>}
      {toMake.length > 0 && canMake && <div style={{ marginTop: 10 }}><Btn busy={busy} onClick={() => void go()}>Make {toMake.length === 1 ? "this item" : `${toMake.length} items`}: production and materials</Btn><p className="hint" style={{ margin: "6px 0 0" }}>Makes a production order for each short item. Materials you are short of get a draft purchase order to the vendor set on the product.</p></div>}
      {toMake.some((l) => !l.hasBom) && <p className="hint" style={{ margin: "8px 0 0" }}>An item without a bill of materials is made without counting material. Add its bill under Production to count it.</p>}
      {d.purchaseOrders.length > 0 && <p className="okbox" data-testid="order-pos" role="status" style={{ padding: "10px 14px", borderRadius: 12, background: "var(--g-t)", margin: "10px 0 0" }}>Purchase order for the materials: {d.purchaseOrders.map((o, i) => <span key={o.id}>{i > 0 && ", "}<Link href={`/app/purchase-orders/${o.id}`} className="lnk">{o.number}</Link> ({o.party}, {o.status === "draft" ? "draft: open it and send it" : o.status.replace("_", " ")})</span>)}.</p>}
      {res && res.noVendor.length > 0 && <p className="warnbox" role="note" style={{ margin: "10px 0 0" }}>No purchase order for {res.noVendor.join(", ")}: the product has no vendor. Set the vendor on the product, or buy it yourself.</p>}
      {plans.length > 0 && plans.every((p) => p.status === "done") && short.length === 0 && <p className="okbox" role="status" style={{ padding: "10px 14px", borderRadius: 12, background: "var(--g-t)", margin: "10px 0 0" }}>Production completed: {plans.map((p, i) => <span key={p.id}>{i > 0 && ", "}<Link href={`/app/production-plan/${p.id}`} className="lnk">{p.number}</Link></span>)}. Everything is in stock. Invoice and deliver in the next step.</p>}
    </Card>
  );
}
