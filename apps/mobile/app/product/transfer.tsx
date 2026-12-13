import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import type { MasterItem, StockVariantHit } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { useDebounced, useLoad } from "../../lib/hooks";
import { friendlyError } from "../../lib/errors";
import { parseAmount } from "../../lib/forms";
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
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const [transit, setTransit] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const hits = useLoad(() => (dq.length > 0 && from ? api.get<StockVariantHit[]>("/stock/variants", { q: dq, godownId: from }) : Promise.resolve([] as StockVariantHit[])), [dq, from]);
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
        <SearchBar value={q} onChange={setQ} placeholder="Search item or colour to add" />
        {(hits.data ?? []).slice(0, 6).map((h) => <Pressable key={h.variantId} accessibilityRole="button" onPress={() => { if (!lines.some((l) => l.hit.variantId === h.variantId)) setLines([...lines, { hit: h, qty: "" }]); setQ(""); }} style={{ minHeight: 48, justifyContent: "center", borderTopWidth: 1, borderTopColor: t.line }}><Txt size={14} weight="600">{h.label}</Txt><Txt size={12} tone={t.muted}>{h.qty} {h.unit} in stock</Txt></Pressable>)}
      </Card>
      <Toggle label="Goods are on the way" hint="Stock leaves now and is added at the destination when you receive it" value={transit} onChange={setTransit} />
      <Field label="Note (optional)" value={note} onChangeText={setNote} autoCapitalize="sentences" maxLength={300} />
      {error ? <Note bad>{error}</Note> : null}
      <Button label="Transfer" onPress={() => void save()} busy={busy} disabled={!ok} />
    </>
  );
}
