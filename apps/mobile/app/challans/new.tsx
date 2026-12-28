import { useEffect, useState } from "react";
import { View } from "react-native";
import { router, useLocalSearchParams, type Href } from "expo-router";
import type { ChallanCover, ChallanDoc, PartyContext, PartyListItem, SalesDoc, SalesDocPage, ShipTo } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { friendlyError } from "../../lib/errors";
import { useDebounced, useLoad } from "../../lib/hooks";
import { shortDate } from "../../lib/format";
import { challanLines } from "../../lib/prod-logic";
import { SHIP_MISSING, shipToMissing } from "../../lib/deliver-logic";
import { DeliverTo } from "../../lib/deliver-to";
import { Select } from "../../lib/ui-forms";
import { Async, Button, Card, Chips, Empty, Field, Note, Row, Screen, Txt, t } from "../../lib/ui";

const TITLE = "New delivery challan";
/** A challan is made from a sales order or invoice: the goods are copied, you choose how much goes in this delivery. */
export default function NewChallan() {
  const { doc } = useLocalSearchParams<{ doc?: string }>();
  return doc ? <Screen title={TITLE} back="/challans"><Make id={doc} /></Screen> : <Pick />;
}

function Pick() {
  const [kind, setKind] = useState<"order" | "invoice">("order");
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const list = useLoad(() => api.get<SalesDocPage>("/sales/docs", { kind, q: dq, limit: 30 }), [kind, dq]);
  return (
    <Screen title={TITLE} back="/challans" top={<>
      <Chips value={kind} onChange={setKind} items={[{ value: "order", label: "Sales orders" }, { value: "invoice", label: "Bills" }]} />
      <Field value={q} onChangeText={setQ} placeholder="Search number or party" returnKeyType="search" />
    </>}>
      <Note>Choose the sales order or bill this delivery is for. A challan does not change stock or accounts.</Note>
      <Async load={list}>{(p) => p.items.length === 0 ? <Empty title="Nothing found" hint="Make a sales order or bill first." /> : (
        <>{p.items.filter((d) => d.status !== "cancelled").map((d, i) => <Row key={d.id} first={i === 0} title={d.partyName} sub={`${d.number || "Draft"} · ${shortDate(d.date)}`} right={`${d.qty}`} onPress={() => router.replace(`/challans/new?doc=${d.id}` as Href)} />)}</>
      )}</Async>
    </Screen>
  );
}

function Make({ id }: { id: string }) {
  const load = useLoad(async () => { const [d, cover] = await Promise.all([api.get<SalesDoc>(`/sales/docs/${id}`), api.get<ChallanCover>(`/challans/for-doc/${id}`)]); return { d, cover }; }, [id]);
  const trans = useLoad(() => api.get<{ items: PartyListItem[] }>("/parties", { kind: "transporter", limit: 100 }).then((p) => p.items).catch(() => [] as PartyListItem[]));
  return <Async load={load}>{({ d, cover }) => cover.rows.length > 0 && Object.values(cover.left).every((n) => n <= 0) ? (
    <Card title={`All the goods on ${d.number} are on a challan`}>{cover.rows.map((c, i) => <Row key={c.id} first={i === 0} href={`/challans/${c.id}`} title={c.number} sub={shortDate(c.date)} />)}</Card>
  ) : <Form d={d} left={cover.left} trans={trans.data ?? []} />}</Async>;
}

function Form({ d, left, trans }: { d: SalesDoc; left: Record<string, number>; trans: PartyListItem[] }) {
  const [qty, setQty] = useState<Record<string, string>>({});
  const [pcs, setPcs] = useState<Record<string, string>>({});
  const [f, setF] = useState({ transporterId: d.transporterId ?? "", lrNo: d.lrNo ?? "", vehicleNo: d.vehicleNo ?? "", reason: "Supply of goods", note: "" });
  const [ship, setShip] = useState<ShipTo | null>(d.shipTo ?? null);
  const ctx = useLoad(() => api.get<PartyContext>("/sales/party-context", { partyId: d.partyId }).catch(() => null), [d.partyId]);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { setErr(""); }, [qty]);
  const lines = challanLines(d.lines, left, qty, pcs);
  const val = (l: SalesDoc["lines"][number]) => qty[l.id] ?? String(left[l.id] ?? l.qty);
  async function save() {
    if (shipToMissing(ship)) return setErr(SHIP_MISSING);
    setBusy(true); setErr("");
    try {
      const c = await api.post<ChallanDoc>("/challans", { partyId: d.partyId, docId: d.id, transporterId: f.transporterId || null, lrNo: f.lrNo, vehicleNo: f.vehicleNo, reason: f.reason, note: f.note, shipTo: ship, lines });
      router.replace(`/challans/${c.id}` as Href);
    } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); }
  }
  return (
    <>
      <Note>For {d.partyName}, against {d.number}. A challan does not change stock or accounts.</Note>
      <Card title="Goods in this delivery">
        {d.lines.map((l, i) => (
          <View key={l.id} style={{ gap: 8, paddingTop: i === 0 ? 0 : 10, borderTopWidth: i === 0 ? 0 : 1, borderTopColor: t.line }}>
            <Txt size={14} weight="600">{l.name} {[l.colour, l.size].filter(Boolean).join(" ")}</Txt>
            <Txt size={12} tone={t.muted}>On the document {l.qty}{(left[l.id] ?? l.qty) < l.qty ? ` · already on a challan ${Math.round((l.qty - left[l.id]!) * 1000) / 1000}` : ""}</Txt>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <View style={{ flex: 1 }}><Field label="Quantity" value={val(l)} onChangeText={(v) => setQty({ ...qty, [l.id]: v })} keyboardType="decimal-pad" /></View>
              <View style={{ flex: 1.4 }}><Field label="Thaan numbers" value={pcs[l.id] ?? ""} onChangeText={(v) => setPcs({ ...pcs, [l.id]: v })} /></View>
            </View>
          </View>
        ))}
      </Card>
      <Card title="Dispatch">
        <DeliverTo ctx={ctx.data} value={ship} onChange={setShip} />
        <Select label="Transporter" value={f.transporterId} onChange={(v) => setF({ ...f, transporterId: v })} allowEmpty emptyLabel="None" placeholder="None" options={trans.map((x) => ({ value: x.id, label: x.name, sub: x.city || undefined }))} />
        <Field label="LR number" value={f.lrNo} onChangeText={(v) => setF({ ...f, lrNo: v })} maxLength={40} />
        <Field label="Vehicle number" value={f.vehicleNo} onChangeText={(v) => setF({ ...f, vehicleNo: v.toUpperCase() })} maxLength={20} autoCapitalize="characters" />
        <Field label="Reason" value={f.reason} onChangeText={(v) => setF({ ...f, reason: v })} maxLength={60} autoCapitalize="sentences" />
        <Field label="Note" value={f.note} onChangeText={(v) => setF({ ...f, note: v })} maxLength={300} autoCapitalize="sentences" />
      </Card>
      {err ? <Note bad>{err}</Note> : null}
      <Button label={`Make challan${lines.length ? ` (${lines.length} item${lines.length === 1 ? "" : "s"})` : ""}`} disabled={lines.length === 0} onPress={() => void save()} busy={busy} />
    </>
  );
}
