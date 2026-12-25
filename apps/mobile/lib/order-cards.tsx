import { useCallback, useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { useFocusEffect } from "expo-router";
import type { OrderStock, PartyContext, SalesDoc, ShipTo } from "@dhagabook/shared";
import { api, idemKey } from "./client";
import { useAccess } from "./access";
import { SHIP_MISSING, shipToMissing } from "./deliver-logic";
import { DeliverTo } from "./deliver-to";
import { friendlyError } from "./errors";
import { useLoad } from "./hooks";
import { PLAN_LABEL, PLAN_TONE } from "./prod-logic";
import { GodownSelect } from "./prod-ui";
import { Badge, Button, Card, Field, Note, Row, Txt, go, t } from "./ui";

type L = SalesDoc["lines"][number];
const cut = (n: number) => Math.round(n * 1000) / 1000;
const pend = (l: L) => Math.max(0, cut(l.qty - (l.dispatchedQty ?? 0)));

/** What is ready to send on an order: send a part now, to its own address, and keep the rest open. */
export function OrderParts({ d, onDone }: { d: SalesDoc; onDone: () => void }) {
  const a = useAccess(), open = d.status === "confirmed", key = useRef(idemKey());
  const [pick, setPick] = useState<Record<string, string>>({}), [ship, setShip] = useState<ShipTo | null>(d.shipTo ?? null), [godown, setGodown] = useState(d.godownId ?? ""), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  useEffect(() => { setShip(d.shipTo ?? null); }, [d.shipTo]);
  const ctx = useLoad(() => (open ? api.get<PartyContext>("/sales/party-context", { partyId: d.partyId }).catch(() => null) : Promise.resolve(null)), [d.partyId, open]);
  const gs = useLoad(() => api.get<{ id: string; archived?: boolean }[]>("/masters/godowns").catch(() => []));
  const parts = d.related.filter((x) => x.kind === "invoice" && x.book === "gst" && x.status !== "cancelled");
  const sent = parts.map((x, i) => <Row key={x.id} first={i === 0} title={x.number} sub={x.deliver || "Main address"} href={`/invoice/${x.id}`} />);
  if (!open) return sent.length ? <Card title="Sent to">{sent}</Card> : null;
  const val = (l: L) => pick[l.id] ?? String(Math.max(0, Math.min(pend(l), l.availableQty ?? pend(l)))), chosen = d.lines.map((l) => ({ variantId: l.variantId, qty: pend(l) > 0 ? Number(val(l)) || 0 : 0 })).filter((x) => x.qty > 0);
  const from = godown || gs.data?.find((g) => !g.archived)?.id || "";
  const send = async () => {
    if (shipToMissing(ship)) return setErr(SHIP_MISSING);
    if (!from) return setErr("Add a godown in Settings first.");
    if (d.lines.some((l) => pend(l) > 0 && Number(val(l)) > pend(l))) return setErr("One quantity is more than what is left on the order.");
    setBusy(true); setErr("");
    try { await api.post(`/sales/docs/${d.id}/convert`, { godownId: from, lines: chosen, shipTo: ship }, key.current); key.current = idemKey(); setPick({}); onDone(); } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); }
  };
  return (
    <Card title="Send in parts" sub="Choose how much goes now and where. The rest stays on the order.">
      {sent}
      {d.lines.map((l) => (
        <View key={l.id} style={{ flexDirection: "row", alignItems: "center", gap: 10, borderTopWidth: 1, borderTopColor: t.line, paddingTop: 10 }}>
          <View style={{ flex: 1, gap: 2 }}><Txt size={15} weight="600">{l.name || l.label}{[l.colour, l.size].filter(Boolean).length ? `, ${[l.colour, l.size].filter(Boolean).join(" ")}` : ""}</Txt><Txt size={12} tone={t.muted}>Ordered {l.qty} · sent {l.dispatchedQty ?? 0}</Txt><Txt size={12} weight="600" tone={pend(l) === 0 || (l.availableQty ?? 0) >= pend(l) ? t.receive.text : t.pay.text}>{pend(l) === 0 ? "All sent" : (l.availableQty ?? 0) >= pend(l) ? "Ready now" : `Short: ${Math.max(0, l.availableQty ?? 0)} free`}</Txt></View>
          {pend(l) > 0 ? <View style={{ width: 96 }}><Field accessibilityLabel={`Send now: ${l.name}`} value={val(l)} onChangeText={(v) => setPick({ ...pick, [l.id]: v })} keyboardType="decimal-pad" style={{ textAlign: "right" }} /></View> : null}
        </View>
      ))}
      {a.can("sales", "create") ? <>
        <DeliverTo ctx={ctx.data} value={ship} onChange={setShip} label="Deliver this part to" />
        {(gs.data?.length ?? 0) > 1 ? <GodownSelect label="Send from" value={from} onChange={setGodown} /> : null}
        {err ? <Note bad>{err}</Note> : null}
        <Button label="Invoice these quantities" busy={busy} disabled={chosen.length === 0} onPress={() => void send()} />
      </> : null}
    </Card>
  );
}

/** What stock holds for the order, what is short and what is being made for it. One button sends the short items to production. */
export function OrderStockCard({ orderId, onChange }: { orderId: string; onChange: () => void }) {
  const a = useAccess(), can = a.can("production", "create"), load = useLoad(() => api.get<OrderStock>(`/production-plans/for-order/${orderId}`).catch(() => null), [orderId]), reload = load.reload, d = load.data;
  useFocusEffect(useCallback(() => { reload(); }, [reload]));
  const [busy, setBusy] = useState(false), [err, setErr] = useState(""), [noVendor, setNoVendor] = useState<string[]>([]);
  if (!d || d.lines.length === 0) return null;
  const toMake = d.lines.filter((l) => l.toMake > 0), short = d.lines.some((l) => l.short > 0);
  const make = async () => { setBusy(true); setErr(""); try { const r = await api.post<{ noVendor: string[] }>(`/production-plans/for-order/${orderId}`, {}); setNoVendor(r.noVendor); reload(); onChange(); } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); } };
  return (
    <Card title="Stock for this order" sub={short ? "Some items are not in stock. Make them, then invoice when they are ready." : "Everything is in stock. You can invoice and deliver."}>
      {d.lines.map((l, i) => (
        <View key={l.variantId}>
          <Row first={i === 0} title={l.label} sub={`Needs ${l.pending} · in stock ${l.inStock}`} right={<Badge label={l.short <= 0 ? "In stock" : l.toMake <= 0 ? "Being made" : `Short ${l.short}`} tone={l.short <= 0 ? "good" : l.toMake <= 0 ? "warn" : "bad"} />} />
          {l.plans.map((p) => <Row key={p.id} first title={p.number} sub={`${p.qty}${p.step ? ` · ${p.step}` : ""}`} href={`/production/${p.id}`} right={<Badge label={PLAN_LABEL[p.status as keyof typeof PLAN_LABEL] ?? p.status} tone={PLAN_TONE[p.status as keyof typeof PLAN_TONE] ?? "muted"} />} />)}
        </View>
      ))}
      {d.purchaseOrders.length ? <><Txt size={13} weight="600" tone={t.muted}>Purchase order for the material</Txt>{d.purchaseOrders.map((o, i) => <Row key={o.id} first={i === 0} title={o.number} sub={`${o.party} · ${o.status.replace("_", " ")}`} onPress={() => go(`/purchase/order/${o.id}`)} />)}</> : null}
      {err ? <Note bad>{err}</Note> : null}
      {noVendor.length ? <Note bad>No purchase order for {noVendor.join(", ")}: the product has no vendor.</Note> : null}
      {toMake.length && can ? <><Button label={`Make ${toMake.length === 1 ? "this item" : `${toMake.length} items`} and buy material`} busy={busy} onPress={() => void make()} /><Note>Makes a production order for each short item, and a draft purchase order for material you are short of.{toMake.some((l) => !l.hasBom) ? " An item without a bill of materials is made without counting material." : ""}</Note></> : null}
    </Card>
  );
}
