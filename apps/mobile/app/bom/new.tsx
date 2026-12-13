import { useState } from "react";
import { View } from "react-native";
import { router, useLocalSearchParams, type Href } from "expo-router";
import type { BomRow } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { friendlyError } from "../../lib/errors";
import { useLoad } from "../../lib/hooks";
import { blankLine, bomPayload, num, type BomLineForm } from "../../lib/prod-logic";
import { VariantSelect } from "../../lib/prod-ui";
import { Async, Button, Card, Field, Note, Screen, Txt, t } from "../../lib/ui";
import { Pressable } from "react-native";
import { Ico } from "../../lib/icons";

/** New bill of materials, or edit one (?id=). */
export default function BomForm() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const load = useLoad(() => api.get<BomRow[]>("/boms"));
  return (
    <Screen title={id ? "Edit bill of materials" : "New bill of materials"} back={id ? `/bom/${id}` : "/bom"}>
      <Async load={load}>{(rows) => <Form row={rows.find((r) => r.id === id)} others={rows} />}</Async>
    </Screen>
  );
}

function Form({ row, others }: { row?: BomRow; others: BomRow[] }) {
  const [f, setF] = useState({ name: row?.name ?? "", outputQty: String(row?.outputQty ?? 1), unit: row?.unit ?? "pcs", note: row?.note ?? "" });
  const [lines, setLines] = useState<BomLineForm[]>(row?.lines.map((l) => ({ component: l.component, qty: String(l.qty), unit: l.unit, rate: String(l.rate), variantId: l.variantId ?? "", label: "" })) ?? [blankLine()]);
  const [out, setOut] = useState({ id: row?.outputVariantId ?? "", label: "" });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (i: number, k: keyof BomLineForm, v: string) => setLines(lines.map((l, j) => (j === i ? { ...l, [k]: v } : l)));
  const dup = others.filter((o) => !!out.id && o.outputVariantId === out.id && o.id !== row?.id);
  const named = lines.filter((l) => l.component.trim());
  async function save() {
    if (!f.name.trim()) return setErr("Enter the item name.");
    if (num(f.outputQty) <= 0) return setErr("Enter how many one batch makes.");
    if (named.some((l) => num(l.qty) <= 0)) return setErr("Every component needs a quantity.");
    setBusy(true); setErr("");
    try {
      const body = bomPayload(f, lines, out.id);
      const r = row ? await api.patch<BomRow>(`/boms/${row.id}`, body) : await api.post<BomRow>("/boms", body);
      router.replace(`/bom/${r.id}` as Href);
    } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); }
  }
  return (
    <>
      <Card title="Finished item">
        <VariantSelect label="Finished product" value={out.id} current={out.label || f.name} onChange={(id, label) => { setOut({ id, label }); setF((x) => ({ ...x, name: !x.name || x.name === out.label ? label || x.name : x.name })); }} />
        {dup.length > 0 ? <Note>This product already has a bill of materials: {dup.map((d) => d.name).join(", ")}.</Note> : null}
        <Field label="Item name" value={f.name} onChangeText={(v) => setF({ ...f, name: v })} maxLength={120} autoCapitalize="words" />
        <View style={{ flexDirection: "row", gap: 10 }}>
          <View style={{ flex: 1 }}><Field label="Makes" value={f.outputQty} onChangeText={(v) => setF({ ...f, outputQty: v })} keyboardType="decimal-pad" /></View>
          <View style={{ flex: 1 }}><Field label="Unit" value={f.unit} onChangeText={(v) => setF({ ...f, unit: v })} maxLength={12} /></View>
        </View>
      </Card>
      <Card title="Components">
        <Note>Link each component to a stock item: it is then used up from stock when a plan using this bill is marked Done. {named.length > 0 ? `${named.filter((l) => l.variantId).length} of ${named.length} linked.` : ""}</Note>
        {lines.map((l, i) => (
          <View key={i} style={{ borderWidth: 1, borderColor: t.line, borderRadius: 14, padding: 10, gap: 10 }}>
            <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 8 }}>
              <View style={{ flex: 1 }}><Field label={`Component ${i + 1}`} value={l.component} onChangeText={(v) => set(i, "component", v)} autoCapitalize="words" /></View>
              <Pressable accessibilityLabel={`Remove component ${i + 1}`} onPress={() => setLines(lines.filter((_, j) => j !== i))} style={{ width: 44, height: 48, alignItems: "center", justifyContent: "center" }}><Ico n="trash" size={20} color={t.alert} /></Pressable>
            </View>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <View style={{ flex: 1 }}><Field label="Qty" value={l.qty} onChangeText={(v) => set(i, "qty", v)} keyboardType="decimal-pad" /></View>
              <View style={{ flex: 1 }}><Field label="Unit" value={l.unit} onChangeText={(v) => set(i, "unit", v)} maxLength={12} /></View>
              <View style={{ flex: 1 }}><Field label="Rate" value={l.rate} onChangeText={(v) => set(i, "rate", v)} keyboardType="decimal-pad" /></View>
            </View>
            <VariantSelect label="Stock item" value={l.variantId} current={l.label || l.component} onChange={(id, label, unit) => setLines(lines.map((x, j) => (j === i ? { ...x, variantId: id, label, component: x.component || label, unit: unit && !x.qty ? unit : x.unit } : x)))} />
          </View>
        ))}
        <Button kind="ghost" label="Add component" onPress={() => setLines([...lines, blankLine()])} />
        <Txt size={12} tone={t.muted}>{named.length} component{named.length === 1 ? "" : "s"}</Txt>
      </Card>
      <Field label="Note" value={f.note} onChangeText={(v) => setF({ ...f, note: v })} maxLength={300} autoCapitalize="sentences" />
      {err ? <Note bad>{err}</Note> : null}
      <Button label={row ? "Save changes" : "Save bill of materials"} onPress={() => void save()} busy={busy} />
    </>
  );
}
