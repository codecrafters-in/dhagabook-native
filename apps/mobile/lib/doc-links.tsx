import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import { router, useFocusEffect, type Href } from "expo-router";
import type { ChallanCover, OrderStock, PartyContext, PartyListItem, SalesDoc, ShipTo, StockVariantHit } from "@dhagabook/shared";
import { useAccess } from "./access";
import { api, idemKey } from "./client";
import { SHIP_MISSING, shipToMissing } from "./deliver-logic";
import { DeliverTo } from "./deliver-to";
import { chainOf, docHref, docName, orderIdOf } from "./doc-links-logic";
import { friendlyError } from "./errors";
import { rupees, shortDate } from "./format";
import { useLoad } from "./hooks";
import { PLAN_LABEL, PLAN_TONE } from "./prod-logic";
import { GodownSelect } from "./prod-ui";
import { PO_LABEL } from "./purchase-calc";
import { DateBox, Select, SheetFrame } from "./ui-forms";
import { Badge, Button, Card, Field, Note, Row, Txt, go, t } from "./ui";

/** A party's name that opens the party. */
export const PartyLink = ({ id, name, size = 16 }: { id: string; name: string; size?: number }) => (
  <Pressable accessibilityRole="link" accessibilityLabel={`Open ${name}`} onPress={() => go(`/party/${id}`)} style={{ minHeight: 32, justifyContent: "center" }}><Txt size={size} weight="700" tone={t.primary}>{name}</Txt></Pressable>
);

export interface PoLink { id: string; number: string; status: string; party?: string }
/** Purchase orders as rows that open them. */
export const PoRows = ({ list, label, first }: { list: PoLink[]; label?: boolean; first?: boolean }) => (
  <>{list.map((o, i) => <Row key={o.id} first={!!first && i === 0} title={label ? `Purchase order ${o.number}` : o.number} sub={o.party} href={`/purchase/order/${o.id}`} next right={<Badge label={PO_LABEL[o.status] ?? o.status} tone={o.status === "received" ? "good" : o.status === "cancelled" || o.status === "draft" ? "muted" : "warn"} />} />)}</>
);

/** Everything made in the same sale, one tap away: quote, order, invoices, notes, production, purchase orders and challans. */
export function LinkedDocs({ d }: { d: SalesDoc }) {
  const a = useAccess(), oid = orderIdOf(d), prod = a.mods.production && a.can("production", "view"), goods = (d.kind === "order" || d.kind === "invoice") && d.status !== "draft";
  const load = useLoad(async () => {
    const [order, made, cover] = await Promise.all([
      oid && oid !== d.id ? api.get<SalesDoc>(`/sales/docs/${oid}`).catch(() => null) : null,
      oid && prod ? api.get<OrderStock>(`/production-plans/for-order/${oid}`).catch(() => null) : null,
      goods ? api.get<ChallanCover>(`/challans/for-doc/${d.id}`).catch(() => null) : null,
    ]);
    return { order, made, cover };
  }, [d, oid, prod, goods]);
  const x = load.data, docs = chainOf(d, x?.order ?? null), plans = x?.made?.productionPlans ?? [], pos = x?.made?.purchaseOrders ?? [], challans = x?.cover?.rows ?? [];
  const canSend = goods && d.status !== "cancelled" && a.can("sales", "create") && !!x?.cover && Object.values(x.cover.left).some((n) => n > 0);
  const n = docs.length + plans.length + pos.length + challans.length;
  if (!n && !canSend) return null;
  return (
    <Card title="Linked documents" sub={n ? undefined : "Nothing made from this yet."}>
      {docs.map((r, i) => <Row key={r.id} first={i === 0} title={`${docName(r)} ${r.number}`} sub={r.kind === "invoice" && r.deliver ? `To ${r.deliver}` : undefined} href={docHref(r)} next right={r.status === "cancelled" ? <Badge label="Cancelled" tone="muted" /> : rupees(r.total)} />)}
      {plans.map((p) => <Row key={p.id} title={`Production ${p.number}`} sub={`${p.qty} · ${p.item}`} href={`/production/${p.id}`} next right={<Badge label={PLAN_LABEL[p.status as keyof typeof PLAN_LABEL] ?? p.status} tone={PLAN_TONE[p.status as keyof typeof PLAN_TONE] ?? "muted"} />} />)}
      <PoRows list={pos} label />
      {challans.map((c) => <Row key={c.id} title={`Delivery challan ${c.number}`} sub={shortDate(c.date, true)} href={`/challans/${c.id}`} next right={c.status === "cancelled" ? <Badge label="Cancelled" tone="muted" /> : undefined} />)}
      {canSend ? <Button kind="ghost" label={challans.length ? "Make challan for the rest" : "Make delivery challan"} onPress={() => go(`/challans/new?doc=${d.id}`)} /> : null}
    </Card>
  );
}

/** An open quote: what stock holds, and one tap to make the order, the order with its invoice, or the order with production. */
export function QuoteNext({ d }: { d: SalesDoc }) {
  const a = useAccess(), create = a.can("sales", "create"), make = create && a.mods.production && a.can("production", "create");
  const have = useLoad(async () => Object.fromEntries(await Promise.all([...new Set(d.lines.map((l) => l.variantId))].map(async (v) => [v, await api.get<StockVariantHit[]>("/stock/variants", { q: "", variantId: v }).then((r) => r.find((h) => h.variantId === v)?.qty ?? 0).catch(() => null)] as const))), [d]);
  const gs = useLoad(() => api.get<{ id: string; archived?: boolean }[]>("/masters/godowns").then((l) => l.filter((g) => !g.archived)).catch(() => []));
  const [godown, setGodown] = useState(""), [busy, setBusy] = useState(""), [err, setErr] = useState(""), key = useRef(idemKey()), from = godown || d.godownId || gs.data?.[0]?.id || "";
  const need = new Map<string, number>(); for (const l of d.lines) need.set(l.variantId, (need.get(l.variantId) ?? 0) + l.qty);
  const rows = [...need].map(([v, qty]) => { const l = d.lines.find((x) => x.variantId === v)!, h = have.data?.[v] ?? null; return { v, qty, label: l.name ? `${l.name}${[l.colour, l.size].filter(Boolean).length ? `, ${[l.colour, l.size].filter(Boolean).join(" ")}` : ""}` : l.label, have: h, short: h === null ? 0 : Math.max(0, Math.round((qty - Math.max(0, h)) * 1000) / 1000) }; });
  const short = rows.filter((r) => r.short > 0);
  /** The order is made first; when the next part fails the order still opens, with the reason on it. */
  async function run(kind: "order" | "invoice" | "make") {
    if (busy) return;
    setBusy(kind); setErr("");
    let order: SalesDoc | null = null, notice = "";
    try {
      order = await api.post<SalesDoc>(`/sales/docs/${d.id}/convert`, {}, key.current);
      if (kind === "invoice") await api.post(`/sales/docs/${order.id}/convert`, { godownId: from }, idemKey());
      if (kind === "make") { const r = await api.post<{ noVendor: string[] }>(`/production-plans/for-order/${order.id}`, {}); if (r.noVendor.length) notice = `No purchase order for ${r.noVendor.join(", ")}: the product has no vendor.`; }
    } catch (x) {
      if (!order) { setErr(friendlyError(x)); setBusy(""); return; }
      notice = `The order is made, but ${kind === "make" ? "production could not start" : "the invoice could not be made"}: ${friendlyError(x)}`;
    }
    setBusy(""); router.push(`/invoice/${order.id}${notice ? `?notice=${encodeURIComponent(notice)}` : ""}` as Href);
  }
  return (
    <Card title="Stock for this quote" sub={!have.data ? undefined : short.length ? "Some items are not in stock. Make them, then invoice." : "Everything is in stock. You can invoice it now."}>
      {rows.map((r, i) => <Row key={r.v} first={i === 0} title={r.label} sub={`Needs ${r.qty}${r.have === null ? "" : ` · in stock ${Math.max(0, r.have)}`}`} right={r.have === null ? undefined : <Badge label={r.short ? `Short ${r.short}` : "In stock"} tone={r.short ? "bad" : "good"} />} />)}
      {create ? <>
        {(gs.data?.length ?? 0) > 1 ? <GodownSelect label="Goods leave from" value={from} onChange={setGodown} /> : null}
        {err ? <Note bad>{err}</Note> : null}
        <Button label="Make order" busy={busy === "order"} disabled={!!busy} onPress={() => void run("order")} />
        {short.length && make ? <><Button kind="ghost" label={`Make order and produce ${short.length === 1 ? "this item" : `${short.length} items`}`} busy={busy === "make"} disabled={!!busy} onPress={() => void run("make")} /><Note>Makes the sales order, a production order for each short item, and a draft purchase order for material you are short of.</Note></> : null}
        {!short.length ? <Button kind="ghost" label="Make order and invoice" busy={busy === "invoice"} disabled={!!busy || !from} onPress={() => void run("invoice")} /> : null}
      </> : null}
    </Card>
  );
}

/** Where a sales order stands: to pack, packed, delivered. */
export function OrderDelivery({ d, onDone }: { d: SalesDoc; onDone: () => void }) {
  const can = useAccess().can("sales", "edit"), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  if (d.kind !== "order" || (d.status !== "confirmed" && d.status !== "invoiced")) return null;
  const invoiced = d.related.some((x) => x.kind === "invoice" && x.status !== "cancelled"), f = d.fulfil;
  const move = async () => { setBusy(true); setErr(""); try { await api.post(`/sales/docs/${d.id}/fulfil`, { status: f === "delivered" ? "to_pack" : f === "ready" ? "delivered" : "ready" }); onDone(); } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); } };
  return (
    <Card title="Delivery">
      <View style={{ alignSelf: "flex-start" }}><Badge label={d.status === "invoiced" || f === "delivered" ? "Delivered" : f === "ready" ? "Packed, ready to ship" : "To pack"} tone={d.status === "invoiced" || f === "delivered" ? "good" : "warn"} /></View>
      {err ? <Note bad>{err}</Note> : null}
      {d.status === "confirmed" && can ? f === "ready" && !invoiced ? <Note>Make the invoice before marking this order delivered.</Note>
        : <Button kind="ghost" busy={busy} label={f === "delivered" ? "Undo delivered" : f === "ready" ? "Mark delivered" : "Mark packed, ready to ship"} onPress={() => void move()} /> : null}
    </Card>
  );
}

/** Transporter, LR number, vehicle and address of an issued order or invoice. The LR often comes after the bill is made. */
export function DispatchEdit({ d, onSaved }: { d: SalesDoc; onSaved: () => void }) {
  const can = useAccess().can("sales", "edit"), [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const start = useCallback(() => ({ transporterId: d.transporterId ?? "", lrNo: d.lrNo ?? "", vehicleNo: d.vehicleNo ?? "", dispatchedOn: d.dispatchedOn ?? "", note: d.note ?? "", bales: d.bales ? String(d.bales) : "", freightTerms: d.freightTerms ?? "" }), [d]);
  const [f, setF] = useState(start), [ship, setShip] = useState<ShipTo | null>(d.shipTo ?? null);
  useEffect(() => { if (open) { setF(start()); setShip(d.shipTo ?? null); setErr(""); } }, [open, start, d.shipTo]);
  const look = useLoad(() => (open ? Promise.all([api.get<{ items: PartyListItem[] }>("/parties", { kind: "transporter", limit: 100 }).then((p) => p.items).catch(() => []), api.get<PartyContext>("/sales/party-context", { partyId: d.partyId }).catch(() => null)]) : Promise.resolve(null)), [open, d.partyId]);
  if (!can || (d.kind !== "invoice" && d.kind !== "order") || d.status === "cancelled" || d.status === "draft") return null;
  const trans = (look.data?.[0] ?? []).map((x) => ({ value: x.id, label: x.name }));
  if (d.transporterId && d.transporterName && !trans.some((x) => x.value === d.transporterId)) trans.unshift({ value: d.transporterId, label: d.transporterName });
  const save = async () => {
    if (shipToMissing(ship)) return setErr(SHIP_MISSING);
    setBusy(true); setErr("");
    try {
      await api.put(`/sales/docs/${d.id}/dispatch`, { transporterId: f.transporterId || null, lrNo: f.lrNo.trim(), vehicleNo: f.vehicleNo.trim(), dispatchedOn: f.dispatchedOn || null, note: f.note.trim(), bales: Math.max(0, Math.floor(Number(f.bales) || 0)), freightTerms: f.freightTerms, ...(JSON.stringify(ship) !== JSON.stringify(d.shipTo ?? null) ? { shipTo: ship } : {}) });
      setOpen(false); onSaved();
    } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); }
  };
  return (
    <>
      <Button kind="ghost" label={d.lrNo || d.transporterName ? "Edit dispatch details" : "Add dispatch details"} onPress={() => setOpen(true)} />
      <SheetFrame visible={open} title="Dispatch details" onClose={() => setOpen(false)} footer={<View style={{ gap: 8 }}>{err ? <Note bad>{err}</Note> : null}<Button label="Save dispatch" busy={busy} onPress={() => void save()} /></View>}>
        <Select label="Transporter" value={f.transporterId} onChange={(v) => setF({ ...f, transporterId: v })} allowEmpty emptyLabel="None" placeholder="None" options={trans} />
        <Field label="LR number" value={f.lrNo} onChangeText={(v) => setF({ ...f, lrNo: v })} maxLength={40} autoCapitalize="characters" />
        <Field label="Vehicle number" value={f.vehicleNo} onChangeText={(v) => setF({ ...f, vehicleNo: v.toUpperCase() })} maxLength={20} autoCapitalize="characters" />
        <DateBox label="Sent on" value={f.dispatchedOn} onChange={(v) => setF({ ...f, dispatchedOn: v })} optional />
        <Field label="Bales" value={f.bales} onChangeText={(v) => setF({ ...f, bales: v.replace(/\D/g, "") })} keyboardType="number-pad" placeholder="0" />
        <Select label="Freight" value={f.freightTerms} onChange={(v) => setF({ ...f, freightTerms: v })} allowEmpty emptyLabel="Not set" placeholder="Not set" options={[{ value: "paid", label: "Paid" }, { value: "to_pay", label: "To pay" }, { value: "included", label: "Included" }]} />
        <DeliverTo ctx={look.data?.[1] ?? null} value={ship} onChange={setShip} />
        <Field label="Note on the document" value={f.note} onChangeText={(v) => setF({ ...f, note: v })} maxLength={300} autoCapitalize="sentences" />
      </SheetFrame>
    </>
  );
}

/** The bill made together with this one (the CH bill of a sale) or the invoice of an order: what is still due on it, and a tap to receive it. */
export function PayLinked({ d }: { d: SalesDoc }) {
  const a = useAccess(), inv = d.kind === "order" ? d.related.find((x) => x.kind === "invoice" && x.book === "gst" && x.status !== "cancelled")?.id ?? null : null, pay = a.can("payments", "create");
  const load = useLoad(async () => {
    const one = inv ? await api.get<SalesDoc>(`/sales/docs/${inv}`).catch(() => null) : null, pid = d.kind === "invoice" ? d.pairId : one?.pairId;
    return [one, pid && a.ch ? await api.get<SalesDoc>(`/sales/docs/${pid}`).catch(() => null) : null].filter((x): x is SalesDoc => !!x && x.status === "confirmed" && x.outstanding > 0);
  }, [d, inv, a.ch]);
  const reload = load.reload;
  useFocusEffect(useCallback(() => { reload(); }, [reload]));
  if (!pay || !load.data?.length) return null;
  return <>{load.data.map((x) => <Button key={x.id} kind={x.book === "ch" ? "ghost" : undefined} label={`Receive ${rupees(x.outstanding)} on ${x.book === "ch" ? "CH bill" : "invoice"} ${x.number}`} onPress={() => go(`/payment?partyId=${x.partyId}&againstId=${x.id}&amount=${x.outstanding}`)} />)}</>;
}
