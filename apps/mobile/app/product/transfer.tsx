import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import type { MasterItem, StockVariantHit } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { useDebounced, useLoad } from "../../lib/hooks";
import { friendlyError } from "../../lib/errors";
import { inr } from "../../lib/format";
import { parseAmount } from "../../lib/forms";
import { AddQty } from "../../lib/pick-items";
import { SheetFrame } from "../../lib/ui-forms";
import { Select, SearchBar, Toggle } from "../../lib/ui-items";
import { Async, Button, Card, Field, Note, Screen, Txt, t } from "../../lib/ui";

interface Line { hit: StockVariantHit; qty: string }

/** Move stock from one godown to another (same call as the web Transfers page). */
export default function Transfer() {
  const { from: fromParam, variantId } = useLocalSearchParams<{ from?: string; variantId?: string }>();
  const load = useLoad(() => api.get<MasterItem[]>("/masters/godowns").then((g) => g.filter((x) => !x.archived)));
  return <Screen title="Transfer stock" back="/stock"><Async load={load}>{(g) => <Form godowns={g} from={fromParam} variantId={variantId} />}</Async></Screen>;
}

function Form({ godowns, from: f0, variantId }: { godowns: MasterItem[]; from?: string; variantId?: string }) {
  const [from, setFrom] = useState(f0 || godowns[0]?.id || "");
  const [to, setTo] = useState(godowns.find((g) => g.id !== (f0 || godowns[0]?.id))?.id ?? "");
  const [lines, setLines] = useState<Line[]>([]);
  const [adding, setAdding] = useState(false);
  const [transit, setTransit] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const setQty = (hit: StockVariantHit, qty: string) => setLines((l) => (qty === "0" ? l.filter((x) => x.hit.variantId !== hit.variantId) : l.some((x) => x.hit.variantId === hit.variantId) ? l.map((x) => (x.hit.variantId === hit.variantId ? { ...x, qty } : x)) : [...l, { hit, qty }]));
  useEffect(() => {
    if (!variantId || !from) return;
    void api.get<StockVariantHit[]>("/stock/variants", { q: "", godownId: from, variantId }).then((r) => { const h = r.find((x) => x.variantId === variantId); if (h) setLines([{ hit: h, qty: "" }]); }).catch(() => undefined);
  }, [variantId]);
  const ok = lines.length > 0 && lines.every((l) => parseAmount(l.qty)) && from && to && from !== to;

  async function save() {
    setBusy(true); setError("");
    try {
      await api.post("/stock/transfer", { fromGodownId: from, toGodownId: to, note, inTransit: transit, lines: lines.map((l) => ({ variantId: l.hit.variantId, qty: parseAmount(l.qty)! })) });
      router.replace("/stock");
    } catch (x) { setError(friendlyError(x)); setBusy(false); }
  }
  if (godowns.length < 2) return <Note>You need at least two godowns to transfer stock. Add one in Settings.</Note>;
  return (
    <>
      <Select label="From godown" value={from} onChange={(v) => { setFrom(v); setLines([]); if (v === to) setTo(godowns.find((g) => g.id !== v)?.id ?? ""); }} options={godowns.map((g) => ({ value: g.id, label: g.name }))} />
      <Select label="To godown" value={to} onChange={setTo} options={godowns.filter((g) => g.id !== from).map((g) => ({ value: g.id, label: g.name }))} />
      <Card title="Items">
        {lines.map((l) => (
          <View key={l.hit.variantId} style={{ flexDirection: "row", gap: 8, alignItems: "flex-end", borderTopWidth: 1, borderTopColor: t.line, paddingTop: 8 }}>
            <View style={{ flex: 1 }}><Txt size={14} weight="600">{l.hit.label}</Txt><Txt size={12} tone={t.muted}>{l.hit.qty} {l.hit.unit} here</Txt></View>
            <View style={{ width: 90 }}><Field value={l.qty} onChangeText={(v) => setLines(lines.map((x) => (x === l ? { ...x, qty: v.replace(/[^\d.]/g, "") } : x)))} keyboardType="decimal-pad" placeholder="Qty" /></View>
            <Pressable accessibilityLabel="Remove" onPress={() => setLines(lines.filter((x) => x !== l))} style={{ minHeight: 48, minWidth: 44, justifyContent: "center" }}><Txt size={12} weight="700" tone={t.alert}>Remove</Txt></Pressable>
          </View>
        ))}
        {lines.length === 0 ? <Txt size={13} tone={t.muted}>Nothing added yet.</Txt> : null}
        <Button kind={lines.length ? "ghost" : "primary"} icon="plus" label="Add items" onPress={() => setAdding(true)} disabled={!from} />
      </Card>
      <Toggle label="Goods are on the way" hint="Stock leaves now and is added at the destination when you receive it" value={transit} onChange={setTransit} />
      <Field label="Note (optional)" value={note} onChangeText={setNote} autoCapitalize="sentences" maxLength={300} />
      {error ? <Note bad>{error}</Note> : null}
      <Button label="Transfer" onPress={() => void save()} busy={busy} disabled={!ok} />
      <StockSheet visible={adding} from={from} place={godowns.find((g) => g.id === from)?.name ?? ""} lines={lines} onSet={(h, n) => setQty(h, String(n))} onClose={() => setAdding(false)} />
    </>
  );
}

/** What is in the godown the goods leave from: search stays at the top, tap Add and set the quantity. What is in stock comes first. */
function StockSheet({ visible, from, place, lines, onSet, onClose }: { visible: boolean; from: string; place: string; lines: Line[]; onSet: (h: StockVariantHit, n: number) => void; onClose: () => void }) {
  const [q, setQ] = useState(""), dq = useDebounced(q.trim());
  const hits = useLoad(() => (visible ? api.get<StockVariantHit[]>("/stock/variants", { q: dq, godownId: from }) : Promise.resolve([] as StockVariantHit[])), [visible, dq, from]);
  const close = () => { setQ(""); onClose(); }, rows = [...(hits.data ?? [])].sort((a, b) => Number(b.qty > 0) - Number(a.qty > 0));
  return (
    <SheetFrame visible={visible} title="Add items" onClose={close} top={<SearchBar value={q} onChange={setQ} placeholder="Search item or code" />}
      footer={<Button label={lines.length ? `Done, ${lines.length} item${lines.length === 1 ? "" : "s"} added` : "Close"} onPress={close} />}>
      <Async load={hits}>{() => rows.length === 0 ? <Note>No item found.</Note> : <View>{rows.map((h, i) => {
        const n = parseAmount(lines.find((l) => l.hit.variantId === h.variantId)?.qty ?? "") ?? 0, over = n > h.qty;
        return (
          <View key={h.variantId} style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 64, paddingVertical: 8, borderTopWidth: i ? 1 : 0, borderTopColor: t.line }}>
            <View style={{ flex: 1 }}><Txt size={15} weight="600">{h.label}</Txt><Txt size={12} tone={over ? t.alert : t.muted}>{`${inr(h.qty)} ${h.unit}`.trim()} in {place}{over ? " (more than in stock)" : ""}</Txt></View>
            <AddQty name={h.label} value={n} onChange={(v) => onSet(h, v)} />
          </View>
        );
      })}</View>}</Async>
      {rows.length >= 100 ? <Note>Showing the first 100. Search to find the rest.</Note> : null}
    </SheetFrame>
  );
}
