import { usePaper } from "../../../lib/archive-list";
import { toArchive } from "../../../lib/archive-words";
import { useRef, useState } from "react";
import { Linking, Switch, View } from "react-native";
import { router, useLocalSearchParams, type Href } from "expo-router";
import { fmtQty, whatsappLink, type PartyDetail, type PurchaseOrder, type SalesDoc } from "@dhagabook/shared";
import { DocHead, IconActions } from "../../../lib/doc-head";
import { api, idemKey } from "../../../lib/client";
import { friendlyError } from "../../../lib/errors";
import { useLoad } from "../../../lib/hooks";
import { inr, rupees, shortDate } from "../../../lib/format";
import { dueQty, PO_LABEL, poShownStatus, receiveDefaults } from "../../../lib/purchase-calc";
import { payHref } from "../../../lib/purchase-bits";
import { ActionSheet, ConfirmSheet, InfoSheet } from "../../../lib/sheets";
import { SheetFrame, Select, Stepper } from "../../../lib/ui-forms";
import { Async, Button, Card, Field, IconButton, Note, Row, Screen, Txt, go, t } from "../../../lib/ui";

/** One purchase order: status, lines with received and billed, send to vendor, receive goods, bill, pay, edit, cancel. */
export default function PurchaseOrderView() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const load = useLoad(async () => {
    const po = await api.get<PurchaseOrder>(`/purchase/orders/${id}`);
    const [bills, vendor] = await Promise.all([
      Promise.all(po.bills.map((b) => api.get<SalesDoc>(`/purchase/docs/${b.id}`).catch(() => null))),
      api.get<PartyDetail>(`/parties/${po.partyId}`).catch(() => null),
    ]);
    return { po, bills: bills.filter((b): b is SalesDoc => !!b), vendor };
  }, [id]);
  const godowns = useLoad(() => api.get<{ id: string; name: string }[]>("/masters/godowns"));
  const [menu, setMenu] = useState(false);
  const [recv, setRecv] = useState<Record<string, number> | null>(null);
  const [godownId, setGodownId] = useState("");
  const [makeBill, setMakeBill] = useState(false);
  const [billNo, setBillNo] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [cancel, setCancel] = useState(false), [drop, setDrop] = useState(false);
  const [blocked, setBlocked] = useState("");
  const key = useRef(idemKey());

  async function run(name: string, f: () => Promise<unknown>) {
    setBusy(name); setError("");
    try { await f(); setRecv(null); key.current = idemKey(); load.reload(); } catch (x) { setError(friendlyError(x)); } finally { setBusy(""); }
  }
  async function startCancel() {
    try {
      const { blockers } = await api.get<{ blockers: { text: string }[] }>(`/purchase/orders/${id}/delete-check`);
      if (blockers.length > 0) return setBlocked(blockers.slice(0, 3).map((b) => b.text).join("\n\n"));
      setCancel(true);
    } catch (x) { setBlocked(friendlyError(x)); }
  }
  const d0 = load.data?.po;
  const paper = usePaper("po", "purchase", d0 && d0.status !== "draft" ? d0 : null, load.reload);
  return (
    <Screen title="Purchase order" back="/purchase/orders" refresh={load}
      right={d0 ? <IconButton glyph="more" label="More actions" onPress={() => setMenu(true)} /> : undefined}>
      <ActionSheet visible={menu} onClose={() => setMenu(false)} title={d0?.number} actions={[
        ...(d0 && (d0.status === "draft" || d0.status === "sent") ? [{ label: "Edit order", onPress: () => go(`/purchase/order-new?edit=${id}`) }] : []),
        { label: "Duplicate order", onPress: () => go(`/purchase/order-new?copy=${id}`) },
        { label: "Print", onPress: () => void Linking.openURL(`${process.env.EXPO_PUBLIC_WEB_URL ?? "https://dhagabook-web.vercel.app"}/app/purchase-orders/${id}/print?auto=1`) },
        ...paper.actions,
        ...(d0?.status === "sent" ? [{ label: "Cancel order", danger: true, onPress: () => void startCancel() }] : []),
        ...(d0?.status === "draft" ? [{ label: "Delete draft", danger: true, onPress: () => setDrop(true) }] : []),
      ]} />
      <ConfirmSheet visible={cancel} onClose={() => setCancel(false)} title={`Cancel order ${d0?.number ?? ""}?`} confirmLabel="Cancel order" reason={{ label: "Why is it cancelled?", required: true }}
        onConfirm={async (reason) => { await api.post(`/purchase/orders/${id}/cancel`, { reason }); load.reload(); }} />
      <ConfirmSheet visible={drop} onClose={() => setDrop(false)} title="Delete this draft?" message={toArchive()} confirmLabel="Delete" onConfirm={async () => { await api.del(`/purchase/orders/${id}`); router.replace("/purchase/orders" as Href); }} />
      <InfoSheet visible={!!blocked} title="Cannot cancel yet" message={blocked} onClose={() => setBlocked("")} />
      {paper.note}
      <Async load={load}>{({ po, bills, vendor }) => {
        const shown = poShownStatus(po);
        const due = po.lines.some((l) => l.receivedQty < l.qty);
        const unbilled = po.lines.some((l) => l.billedQty < l.receivedQty);
        const open = po.status === "sent" || po.status === "part_received";
        const gid = godownId || po.godownId || godowns.data?.[0]?.id || "";
        const counted = recv ? po.lines.map((l) => ({ variantId: l.variantId, qty: recv[l.variantId] ?? 0 })).filter((l) => l.qty > 0) : [];
        const owed = bills.reduce((a, b) => a + b.outstanding, 0);
        const billTotal = bills.reduce((a, b) => a + b.total, 0);
        const msg = `Hello ${po.partyName}, please find purchase order ${po.number} dated ${shortDate(po.date, true)} for ${rupees(po.total)}${po.expectedDate ? `, needed by ${shortDate(po.expectedDate, true)}` : ""}. Thank you.`;
        return (
          <>
            <DocHead partyId={po.partyId} party={po.partyName} number={po.number} date={shortDate(po.date, true)} total={rupees(po.total)} chip={{ label: PO_LABEL[shown] ?? shown, tone: shown === "received" ? "good" : shown === "cancelled" || shown === "draft" ? "muted" : "warn" }}>
              {po.expectedDate ? <Txt size={13} tone={t.muted}>Expected by {shortDate(po.expectedDate, true)}</Txt> : null}
              <Note>Goods: {inr(po.receivedQty)} of {inr(po.qty)} received · Bills: {bills.length ? `${bills.length}, ${rupees(billTotal)}${owed > 0 ? `, ${rupees(owed)} to pay` : ", paid"}` : "not billed yet"}</Note>
              {po.status === "cancelled" ? <Note bad>Cancelled{po.cancelReason ? `: ${po.cancelReason}` : ""}</Note> : null}
            </DocHead>
            {po.source ? <Card title="Made for"><Row first title={`${po.source.kind === "sales_order" ? "Sales order" : po.source.kind === "production" ? "Production" : "Job work"} ${po.source.number}`} href={`${po.source.kind === "sales_order" ? "/invoice" : po.source.kind === "production" ? "/production" : "/jobwork"}/${po.source.id}`} /></Card> : null}
            {error ? <Note bad>{error}</Note> : null}
            {po.status === "draft" ? <Button label="Place order" busy={busy === "place"} onPress={() => void run("place", () => api.put(`/purchase/orders/${po.id}`, { partyId: po.partyId, date: po.date, expectedDate: po.expectedDate, godownId: po.godownId, note: po.note, status: "sent", lines: po.lines.map((l) => ({ variantId: l.variantId, qty: l.qty, rate: l.rate, taxPct: l.taxPct })) }))} /> : null}
            {open && due ? <Button label="Receive goods" onPress={() => { setRecv(receiveDefaults(po.lines)); setMakeBill(false); }} /> : null}
            {(open || po.status === "received") && !due && unbilled ? <Button label="Bill the goods received" busy={busy === "bill"} disabled={!gid} onPress={() => void run("bill", () => api.post(`/purchase/orders/${po.id}/bill`, { godownId: gid, vendorBillNo: "", lines: [] }, key.current))} /> : null}
            {po.status !== "cancelled" ? <IconActions items={[
              { icon: "chat", label: "WhatsApp", onPress: () => void Linking.openURL(whatsappLink(vendor?.phone ?? "", msg)) },
              { icon: "print", label: "Print", onPress: () => void Linking.openURL(`${process.env.EXPO_PUBLIC_WEB_URL ?? "https://dhagabook-web.vercel.app"}/app/purchase-orders/${id}/print?auto=1`) },
              (po.status === "draft" || po.status === "sent") && { icon: "edit", label: "Edit", onPress: () => go(`/purchase/order-new?edit=${id}`) },
            ]} /> : null}
            <Card title={`Items (${po.lines.length})`}>
              {po.lines.map((l, i) => (
                <Row key={l.id} first={i === 0} title={l.label} sub={`${inr(l.qty)}${l.unit ? ` ${l.unit}` : ""} x ${rupees(l.rate)} · GST ${l.taxPct}% · received ${fmtQty(l.receivedQty)} · billed ${fmtQty(l.billedQty)}`} right={rupees(l.taxable + l.tax)} />
              ))}
              <Line l="Taxable value" v={rupees(po.subtotal)} /><Line l="Input GST" v={rupees(po.tax)} /><Line l="Total" v={rupees(po.total)} big />
            </Card>
            {bills.length > 0 ? (
              <Card title="Purchase bills">
                {bills.map((b, i) => (
                  <View key={b.id}>
                    <Row first={i === 0} title={b.number} sub={b.outstanding > 0 ? `${rupees(b.outstanding)} due` : "Paid"} next right={rupees(b.total)} href={`/purchase/${b.id}`} />
                    {b.outstanding > 0 ? <Button kind="ghost" label={`Pay ${b.number} ${rupees(b.outstanding)}`} onPress={() => go(payHref(b))} /> : null}
                  </View>
                ))}
              </Card>
            ) : null}
            {po.note ? <Card title="Note"><Txt>{po.note}</Txt></Card> : null}
            <SheetFrame visible={!!recv} title="Receive goods" onClose={() => setRecv(null)}>
              <Note>Type the quantity that arrived. Stock goes up now.</Note>
              {(godowns.data?.length ?? 0) > 1 ? <Select label="Goods arrive in" value={gid} options={(godowns.data ?? []).map((g) => ({ value: g.id, label: g.name }))} onChange={setGodownId} /> : null}
              {po.lines.filter((l) => l.receivedQty < l.qty).map((l) => (
                <View key={l.id} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <View style={{ flex: 1 }}><Txt size={14} weight="600">{l.label}</Txt><Txt size={12} tone={t.muted}>{fmtQty(dueQty(l))} due</Txt></View>
                  <Stepper value={recv?.[l.variantId] ?? 0} onChange={(n) => setRecv({ ...(recv ?? {}), [l.variantId]: Math.min(dueQty(l), n) })} />
                </View>
              ))}
              <Button kind="ghost" label="Everything due has arrived" onPress={() => setRecv(receiveDefaults(po.lines))} />
              {due ? <View style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 48 }}><Txt style={{ flex: 1 }}>Make the purchase bill now</Txt><Switch value={makeBill} onValueChange={setMakeBill} /></View> : null}
              {makeBill ? <Field label="Supplier bill number (optional)" value={billNo} onChangeText={setBillNo} /> : null}
              {error ? <Note bad>{error}</Note> : null}
              <Button label={`Confirm receipt (${inr(counted.reduce((a, l) => a + l.qty, 0))})`} busy={busy === "recv"} disabled={!gid || counted.length === 0}
                onPress={() => void run("recv", () => (makeBill ? api.post(`/purchase/orders/${po.id}/bill`, { godownId: gid, vendorBillNo: billNo.trim(), lines: counted }, key.current) : api.post(`/purchase/orders/${po.id}/receive`, { godownId: gid, lines: counted }, key.current)))} />
            </SheetFrame>
          </>
        );
      }}</Async>
    </Screen>
  );
}

const Line = ({ l, v, big }: { l: string; v: string; big?: boolean }) => (
  <View style={{ flexDirection: "row", justifyContent: "space-between", minHeight: 22, alignItems: "center" }}>
    <Txt size={big ? 15 : 14} weight={big ? "700" : "400"} tone={big ? t.ink : t.muted}>{l}</Txt><Txt size={big ? 17 : 14} weight="700">{v}</Txt>
  </View>
);
