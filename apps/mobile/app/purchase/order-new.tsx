import { useEffect, useMemo, useState } from "react";
import { View } from "react-native";
import { router, useLocalSearchParams, type Href } from "expo-router";
import type { Company, PartyContext, PurchaseOrder, SalesItem } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { friendlyError } from "../../lib/errors";
import { useLoad } from "../../lib/hooks";
import { addDays } from "../../lib/forms";
import { rupees, todayIso } from "../../lib/format";
import { PartyDropdown, type PickedParty } from "../../lib/sales-party-picker";
import { billCalc, sameState, type PLine } from "../../lib/purchase-calc";
import { ItemPicker, LinesEditor, lineFromItem } from "../../lib/purchase-lines";
import { DateField, Select } from "../../lib/ui-forms";
import { Button, Card, Field, Note, Screen, Txt, t } from "../../lib/ui";

/** New purchase order, or edit one (?edit=ID), or copy one (?copy=ID): vendor, dates, godown, items with cost, note. Save as draft or Place order. */
export default function NewPurchaseOrder() {
  const p = useLocalSearchParams<{ edit?: string; copy?: string; partyId?: string }>();
  const today = todayIso();
  const [vendor, setVendor] = useState<PickedParty | null>(null);
  const [lines, setLines] = useState<PLine[]>([]);
  const [date, setDate] = useState(today);
  const [expected, setExpected] = useState(addDays(today, 7));
  const [godownId, setGodownId] = useState("");
  const [note, setNote] = useState("");
  const [picker, setPicker] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const editId = p.edit;
  const godowns = useLoad(() => api.get<{ id: string; name: string }[]>("/masters/godowns"));
  const company = useLoad(() => api.get<Company>("/company"));
  const ctx = useLoad(() => (vendor ? api.get<PartyContext>("/purchase/party-context", { partyId: vendor.id }) : Promise.resolve(null)), [vendor?.id]);
  useEffect(() => { if (!godownId && godowns.data?.[0]) setGodownId(godowns.data[0].id); }, [godowns.data, godownId]);
  useEffect(() => {
    const id = p.edit ?? p.copy;
    if (!id) return;
    void api.get<PurchaseOrder>(`/purchase/orders/${id}`).then((o) => {
      setVendor({ id: o.partyId, name: o.partyName }); setNote(o.note); if (o.godownId) setGodownId(o.godownId);
      if (p.edit) { setDate(o.date); setExpected(o.expectedDate ?? ""); }
      setLines(o.lines.map((l) => ({ variantId: l.variantId, label: l.label, designNo: "", name: l.label, colour: "", size: "", sku: l.sku, unit: l.unit, qty: l.qty, rate: l.rate, taxPct: l.taxPct, discPct: 0, cessPct: 0 })));
    }, (x) => setError(friendlyError(x)));
  }, [p.edit, p.copy]);
  useEffect(() => { if (p.partyId && !vendor) void api.get<{ id: string; name: string; phone?: string }>(`/parties/${p.partyId}`).then((d) => setVendor({ id: d.id, name: d.name, phone: d.phone }), () => undefined); }, [p.partyId]);

  const intra = sameState(ctx.data?.stateCode ?? (ctx.data?.gstin ? ctx.data.gstin.slice(0, 2) : null), company.data?.gstin);
  const calc = useMemo(() => billCalc(lines, { intra }), [lines, intra]);
  const onSet = (i: SalesItem, qty: number) => setLines((ls) => (qty <= 0 ? ls.filter((l) => l.variantId !== i.variantId) : ls.some((l) => l.variantId === i.variantId) ? ls.map((l) => (l.variantId === i.variantId ? { ...l, qty } : l)) : [...ls, lineFromItem(i, qty)]));

  async function save(status: "draft" | "sent") {
    if (!vendor) return setError("Choose a supplier first.");
    if (lines.length === 0) return setError("Add at least one item.");
    setBusy(status); setError("");
    const body = { partyId: vendor.id, date, expectedDate: expected || null, godownId: godownId || null, note: note.trim(), status, lines: lines.map((l) => ({ variantId: l.variantId, qty: l.qty, rate: l.rate, taxPct: l.taxPct })) };
    try {
      const o = editId ? await api.put<PurchaseOrder>(`/purchase/orders/${editId}`, body) : await api.post<PurchaseOrder>("/purchase/orders", body);
      router.replace(`/purchase/order/${o.id}` as Href);
    } catch (x) { setError(friendlyError(x)); setBusy(""); }
  }
  return (
    <Screen title={editId ? "Edit purchase order" : "New purchase order"} back="/purchase/orders">
      <PartyDropdown kind="vendor" value={vendor} onChange={setVendor} />
      {ctx.data ? <Note>{ctx.data.gstin ? "GST registered supplier" : "Supplier"} · You owe {rupees(Math.max(0, ctx.data.outstanding))}</Note> : null}
      <Card title="Order details">
        <DateField label="Order date" value={date} onChange={(v) => setDate(v)} quick={[0]} />
        <DateField label="Expected date" value={expected} onChange={setExpected} quick={[7, 15, 30]} optional />
        {(godowns.data?.length ?? 0) > 1 ? <Select label="Goods arrive in" value={godownId} options={(godowns.data ?? []).map((g) => ({ value: g.id, label: g.name }))} onChange={setGodownId} /> : <Note>Goods arrive in {godowns.data?.[0]?.name ?? "your godown"}.</Note>}
      </Card>
      <LinesEditor lines={lines} onChange={setLines} onAdd={() => setPicker(true)} />
      <Note>The price is what this supplier charged last time, or the purchase cost of the product. You can type another price.</Note>
      <Field label="Note to the supplier" value={note} onChangeText={setNote} autoCapitalize="sentences" />
      <Card title="Order total">
        <Row2 l={`Items (${calc.qty})`} v={rupees(calc.subtotal)} />
        <Row2 l="Input GST" v={rupees(calc.tax)} />
        {calc.roundOff !== 0 ? <Row2 l="Round off" v={rupees(calc.roundOff)} /> : null}
        <Row2 l="Total" v={rupees(calc.total)} big />
      </Card>
      <Note>The order is saved, not sent. Send it to the supplier from the order page. Stock changes only when you receive the goods.</Note>
      {error ? <Note bad>{error}</Note> : null}
      <Button label={editId ? "Save order" : "Place order"} onPress={() => void save("sent")} busy={busy === "sent"} disabled={!!busy} />
      <Button kind="ghost" label="Save as draft" onPress={() => void save("draft")} busy={busy === "draft"} disabled={!!busy} />
      <ItemPicker visible={picker} onClose={() => setPicker(false)} vendorId={vendor?.id} lines={lines} onSet={onSet} />
    </Screen>
  );
}

const Row2 = ({ l, v, big }: { l: string; v: string; big?: boolean }) => (
  <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", minHeight: 28 }}>
    <Txt size={big ? 16 : 14} weight={big ? "700" : "400"} tone={big ? t.ink : t.muted}>{l}</Txt><Txt size={big ? 20 : 14} weight="700">{v}</Txt>
  </View>
);
