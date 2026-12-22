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
  const [d, setD] = useState<Stock | null>(null), [busy, setBusy] = useState(false), [err, setErr] = useState<string>();
  const load = useCallback(() => { void production.orderStock(tid, orderId).then(setD, () => setD(null)); }, [tid, orderId]);
  useEffect(load, [load]);
  if (!d || d.lines.length === 0) return null;
  const toMake = d.lines.filter((l) => l.toMake > 0), short = d.lines.filter((l) => l.short > 0);
  const go = async () => { setBusy(true); setErr(undefined); try { await production.makeForOrder(tid, orderId); load(); onChange?.(); } catch (e) { setErr(e instanceof ApiError ? e.message : "Could not start production."); } finally { setBusy(false); } };
  return (
    <Card title="Stock for this order" sub={short.length === 0 ? "Everything is in stock. You can invoice and deliver." : "Some items are not in stock. Send them to production, then invoice when they are ready."}>
      <div className="sl-rows">
        {d.lines.map((l) => (
          <div className="tr" key={l.variantId} style={{ alignItems: "flex-start", gap: 8 }}>
            <span><b>{l.label}</b><span className="sub" style={{ display: "block" }}>Needs {l.pending} · in stock {l.inStock}</span>
              {l.plans.map((p) => <Link key={p.id} href={`/app/production-plan/${p.id}`} className="sub" style={{ display: "block" }}>{p.number}: {p.qty} <Chip tone={TONE[p.status] ?? "blue"}>{LABEL[p.status] ?? p.status}</Chip></Link>)}
            </span>
            <strong>{l.short <= 0 ? <Chip tone="green">In stock</Chip> : l.toMake <= 0 ? <Chip tone="yellow">Being made</Chip> : <Chip tone="red">Short {l.short}</Chip>}</strong>
          </div>
        ))}
      </div>
      {err && <p className="err" role="alert">{err}</p>}
      {toMake.length > 0 && canMake && <div style={{ marginTop: 10 }}><Btn busy={busy} onClick={() => void go()}>Send {toMake.length === 1 ? "this item" : `${toMake.length} items`} to production</Btn></div>}
      {toMake.some((l) => !l.hasBom) && <p className="hint" style={{ margin: "8px 0 0" }}>An item without a bill of materials is made without counting material. Add its bill under Production to count it.</p>}
    </Card>
  );
}
