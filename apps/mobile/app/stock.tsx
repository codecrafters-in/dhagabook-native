import { useState } from "react";
import { useLocalSearchParams } from "expo-router";
import { View } from "react-native";
import type { MasterItem, StockOverview, StockOverviewRow, TransferRow } from "@dhagabook/shared";
import { api } from "../lib/client";
import { useDebounced, useLoad } from "../lib/hooks";
import { friendlyError } from "../lib/errors";
import { inr, rupees, shortDate } from "../lib/format";
import { ActionSheet } from "../lib/sheets";
import { Select, SearchBar } from "../lib/ui-items";
import { Async, Badge, Button, Card, Chips, Empty, Note, Row, Screen, Txt, go, t } from "../lib/ui";

/** Stock levels per colour and width (filter by godown, low stock, search), adjust, transfer, and the transfers list. */
export default function Stock() {
  const [tab, setTab] = useState<"levels" | "transfers">("levels");
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const [godown, setGodown] = useState("");
  const p = useLocalSearchParams<{ low?: string }>();
  const [low, setLow] = useState(p.low === "1");
  const [slow, setSlow] = useState(false);
  const [row, setRow] = useState<StockOverviewRow | null>(null);
  const godowns = useLoad(() => api.get<MasterItem[]>("/masters/godowns"));
  const gl = (godowns.data ?? []).filter((g) => !g.archived);
  const load = useLoad(() => api.get<StockOverview>("/stock/overview", { q: dq || undefined, godownId: godown || undefined, below: low ? "1" : undefined, slow: slow ? "1" : undefined, limit: 60 }), [dq, godown, low, slow]);
  const transfers = useLoad(() => (tab === "transfers" ? api.get<TransferRow[]>("/stock/transfers") : Promise.resolve([] as TransferRow[])), [tab]);
  const [msg, setMsg] = useState("");
  const unitOf = (i: StockOverviewRow) => i.unit || "";

  async function receive(r: TransferRow) {
    setMsg("");
    try { await api.post(`/stock/transfers/${r.docId}/receive`, {}); transfers.reload(); } catch (x) { setMsg(friendlyError(x)); }
  }
  return (
    <Screen title="Stock" back="/menu" refresh={tab === "levels" ? load : transfers}>
      <Chips value={tab} onChange={setTab} items={[{ value: "levels", label: "Stock levels" }, { value: "transfers", label: "Transfers" }]} />
      <View style={{ flexDirection: "row", gap: 10 }}>
        <View style={{ flex: 1 }}><Button kind="ghost" label="Transfer stock" onPress={() => go(`/product/transfer${godown ? `?from=${godown}` : ""}`)} /></View>
        <View style={{ flex: 1 }}><Button kind="ghost" label="Items" onPress={() => go("/catalog")} /></View>
      </View>
      {tab === "levels" ? (
        <>
          <SearchBar value={q} onChange={setQ} placeholder="Search item, colour or code" />
          {gl.length > 1 ? <Select label="Godown" value={godown} onChange={setGodown} options={[{ value: "", label: "All godowns" }, ...gl.map((g) => ({ value: g.id, label: g.name }))]} /> : null}
          <Chips value={low ? "low" : slow ? "slow" : "all"} onChange={(v) => { setLow(v === "low"); setSlow(v === "slow"); }} items={[{ value: "all", label: "All" }, { value: "low", label: "Low stock" }, { value: "slow", label: "Slow moving" }]} />
          <Async load={load}>{({ kpis, items }) => (
            <>
              <Card>
                <Txt size={12} weight="600" tone={t.muted}>Stock value</Txt>
                <Txt size={26} weight="700">{rupees(kpis.stockValue)}</Txt>
                <Txt size={13} tone={t.muted}>{kpis.belowAlert} low · {kpis.slowMoving} slow · {kpis.designs} designs · {kpis.totals.map((x) => `${inr(x.qty)} ${x.unit}`).join(" + ") || "nothing"} on hand</Txt>
                {kpis.inTransit?.length ? <Txt size={13} tone={t.muted}>On the way: {kpis.inTransit.map((x) => `${inr(x.qty)} ${x.unit}`).join(" + ")}</Txt> : null}
              </Card>
              {items.length === 0 ? <Empty title="No stock found" hint="Try another search or filter." /> : items.map((i, n) => (
                <Row key={i.variantId} first={n === 0} onPress={() => setRow(i)} title={`${i.name}${i.colour ? `, ${i.colour}` : ""}`} sub={`${i.designNo} · ${i.size}${i.promised ? ` · ${inr(i.promised)} promised` : ""}${i.byGodown?.length ? ` · ${i.byGodown.map((g) => `${g.godown} ${inr(g.qty)}`).join(", ")}` : ""}`}
                  right={`${inr(i.onHand)} ${unitOf(i)}`.trim()} rightSub={i.low ? "low" : undefined} />
              ))}
            </>
          )}</Async>
        </>
      ) : (
        <>
          {msg ? <Note bad>{msg}</Note> : null}
          <Async load={transfers}>{(rows) => rows.length === 0 ? <Empty title="No transfers yet" hint="Move stock between godowns." action={{ label: "Transfer stock", href: "/product/transfer" }} /> : rows.map((r, n) => (
            <Row key={r.id} first={n === 0} title={`${r.number}: ${r.from} to ${r.to}`} sub={`${shortDate(r.date, true)} · ${r.items} item${r.items === 1 ? "" : "s"}`} right={<View style={{ alignItems: "flex-end", gap: 4 }}><Txt size={14} weight="600">{inr(r.qty)}</Txt><Badge tone={r.status === "received" ? "good" : r.status === "transit" ? "warn" : "muted"} label={r.status === "transit" ? "On the way" : r.status === "received" ? "Received" : "Cancelled"} /></View>} onPress={r.status === "transit" ? () => void receive(r) : undefined} rightSub={r.status === "transit" ? "tap to receive" : undefined} />
          ))}</Async>
        </>
      )}
      <ActionSheet visible={!!row} onClose={() => setRow(null)} title={row ? `${row.name}${row.colour ? `, ${row.colour}` : ""} ${row.size}` : ""} actions={row ? [
        { label: "Adjust stock", onPress: () => go(`/product/adjust?id=${row.productId}&variantId=${row.variantId}${godown ? `&godown=${godown}` : ""}`) },
        { label: "Transfer to another godown", onPress: () => go(`/product/transfer?variantId=${row.variantId}${godown ? `&from=${godown}` : ""}`) },
        { label: "Open product", onPress: () => go(`/product/${row.productId}`) },
      ] : []} />
    </Screen>
  );
}
