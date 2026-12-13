import { useEffect, useState } from "react";
import { View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import type { SalesItem } from "@dhagabook/shared";
import { api } from "../lib/client";
import { useDebounced, useLoad } from "../lib/hooks";
import { rupees } from "../lib/format";
import { Button, Card, Chips, Field, IconButton, Note, Row, Screen, Txt, t } from "../lib/ui";

interface LabelRow { variantId: string; sku: string; ean13: string; designNo: string; name: string; size: string; colour: string | null; price: number; priceCode: string }
interface Pick { item: SalesItem; count: number }

export default function Labels() {
  const params = useLocalSearchParams<{ designs?: string }>();
  const [kind, setKind] = useState<"barcode" | "qr">("barcode");
  const [picks, setPicks] = useState<Pick[]>([]);
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const [rows, setRows] = useState<LabelRow[] | null>(null);
  const [msg, setMsg] = useState("");
  const hits = useLoad(() => (dq.length > 1 ? api.get<SalesItem[]>("/sales/items", { q: dq }) : Promise.resolve([])), [dq]);
  // Opened from a multi-select on Stock: add every colour and width of the chosen designs.
  useEffect(() => {
    const designs = (params.designs ?? "").split(",").map((d) => d.trim()).filter(Boolean).slice(0, 20);
    if (designs.length === 0) return;
    void Promise.all(designs.map((d) => api.get<SalesItem[]>("/sales/items", { q: d }).then((r) => r.filter((i) => i.designNo === d)).catch(() => [] as SalesItem[]))).then((all) => {
      const items = all.flat();
      setPicks(items.map((item) => ({ item, count: 1 })));
      if (items.length === 0) setMsg("Could not find the variants of the chosen items.");
    });
  }, [params.designs]);
  const bump = (id: string, d: number) => setPicks((p) => p.map((x) => (x.item.variantId === id ? { ...x, count: Math.max(1, x.count + d) } : x)));

  async function preview() {
    setRows(await api.get<LabelRow[]>("/labels", { variantIds: picks.map((p) => p.item.variantId).join(",") }));
  }
  return (
    <Screen title="Print labels" back="/catalog">
      <Chips value={kind} onChange={setKind} items={[{ value: "barcode", label: "Barcode" }, { value: "qr", label: "QR code" }]} />
      <Card title="Items">
        {picks.map((p, i) => (
          <Row key={p.item.variantId} first={i === 0} title={p.item.label} sub={`${p.item.colour} · ${p.item.size}`}
            right={<View style={{ flexDirection: "row", alignItems: "center" }}><IconButton glyph="−" label="Fewer" onPress={() => bump(p.item.variantId, -1)} /><Txt weight="700">{p.count}</Txt><IconButton glyph="+" label="More" onPress={() => bump(p.item.variantId, 1)} /></View>} />
        ))}
        <Field value={q} onChangeText={setQ} placeholder="Add item or scan" />
        {(hits.data ?? []).slice(0, 5).map((i) => <Row key={i.variantId} title={i.label} sub={`${i.colour} · ${i.size}`} onPress={() => { setPicks((p) => (p.some((x) => x.item.variantId === i.variantId) ? p : [...p, { item: i, count: 1 }])); setQ(""); }} />)}
      </Card>
      {rows ? (
        <Card title="Preview">
          {rows.map((r, i) => <Row key={r.variantId} first={i === 0} title={`${r.designNo} ${r.name}`} sub={`${r.sku} · ${r.ean13}`} right={rupees(r.price)} rightSub={`x ${picks.find((p) => p.item.variantId === r.variantId)?.count ?? 1}`} />)}
        </Card>
      ) : null}
      {msg ? <Note>{msg}</Note> : null}
      <Button kind="ghost" label="Preview" disabled={picks.length === 0} onPress={() => void preview().catch((e: Error) => setMsg(e.message))} />
      <Button label="Print" disabled={picks.length === 0} onPress={() => setMsg("Printing is not available on mobile yet. Print labels from the web app.")} />
      <View style={{ height: 1, backgroundColor: t.line }} />
    </Screen>
  );
}
