import { useState } from "react";
import { useLocalSearchParams } from "expo-router";
import type { MasterItem, StockOverview, StockOverviewRow, TransferRow } from "@dhagabook/shared";
import { api } from "../lib/client";
import { useDebounced, useLoad, usePages, useSlice } from "../lib/hooks";
import { friendlyError } from "../lib/errors";
import { inr, rupees, shortDate } from "../lib/format";
import { PAGE } from "../lib/pages";
import { FilterSheet, ListScreen, Segments, Stats } from "../lib/list";
import { ActionSheet } from "../lib/sheets";
import { Lines } from "../lib/ui-items";
import { Badge, Note, Row, Txt, go } from "../lib/ui";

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
  const load = usePages((page) => api.get<StockOverview>("/stock/overview", { q: dq || undefined, godownId: godown || undefined, below: low ? "1" : undefined, slow: slow ? "1" : undefined, offset: (page - 1) * PAGE, limit: PAGE }), [dq, godown, low, slow]);
  const transfers = useLoad(() => (tab === "transfers" ? api.get<TransferRow[]>("/stock/transfers") : Promise.resolve([] as TransferRow[])), [tab]);
  const [sheet, setSheet] = useState(false);
  const levels = tab === "levels", k = load.data?.kpis, w = q.trim().toLowerCase();
  const moves = useSlice((transfers.data ?? []).filter((r) => !w || `${r.number} ${r.from} ${r.to}`.toLowerCase().includes(w)), [tab, w]);
  const [msg, setMsg] = useState("");

  async function receive(r: TransferRow) {
    setMsg("");
    try { await api.post(`/stock/transfers/${r.docId}/receive`, {}); transfers.reload(); } catch (x) { setMsg(friendlyError(x)); }
  }
  return (
    <ListScreen title="Stock" add={{ label: "Transfer stock", href: `/product/transfer${godown ? `?from=${godown}` : ""}`, short: { text: "Transfer", icon: "swap" } }}
      load={levels ? load : transfers} pages={levels ? load.pages : moves.pages} noun={levels ? ["item", "items"] : ["transfer", "transfers"]}
      tabs={<Segments value={tab} onChange={(v) => { setTab(v); setQ(""); }} items={[{ value: "levels", label: "Stock levels" }, { value: "transfers", label: "Transfers" }]} />}
      search={{ value: q, onChange: setQ, placeholder: levels ? "Search item, colour or code" : "Search number or godown", ...(levels && gl.length > 1 ? { onFilters: () => setSheet(true), active: godown ? 1 : 0 } : {}) }}
      chips={levels ? { value: low ? "low" : slow ? "slow" : "all", onChange: (v: string) => { setLow(v === "low"); setSlow(v === "slow"); }, items: [{ value: "all", label: "All" }, { value: "low", label: "Low stock" }, { value: "slow", label: "Slow moving" }] } : undefined}
      tags={levels && godown ? [{ label: gl.find((g) => g.id === godown)?.name ?? "Godown", clear: () => setGodown("") }] : []}
      summary={levels ? (k ? <Stats items={[{ label: "Stock value", value: rupees(k.stockValue), note: `${k.totals.map((x) => `${inr(x.qty)} ${x.unit}`.trim()).join(" + ") || "Nothing"} on hand` }, { label: "Low stock", value: String(k.belowAlert), note: k.inTransit?.length ? `On the way: ${k.inTransit.map((x) => `${inr(x.qty)} ${x.unit}`).join(" + ")}` : `${k.slowMoving} slow moving` }]} /> : null) : msg ? <Note bad>{msg}</Note> : null}
      empty={{ narrowed: levels || !!q, title: "No transfers yet", hint: "Move stock between godowns." }}
      sheets={<>
        <FilterSheet visible={sheet} onClose={() => setSheet(false)} active={godown ? 1 : 0} onClear={() => setGodown("")} pages={load.pages} busy={load.loading || !load.data} noun={["item", "items"]}>
          <Txt size={15} weight="700">Godown</Txt>
          <Lines value={godown} onChange={setGodown} items={[{ value: "", label: "All godowns" }, ...gl.map((g) => ({ value: g.id, label: g.name }))]} />
        </FilterSheet>
      <ActionSheet visible={!!row} onClose={() => setRow(null)} title={row ? `${row.name}${row.colour ? `, ${row.colour}` : ""} ${row.size}` : ""} actions={row ? [
        { label: "Adjust stock", onPress: () => go(`/product/adjust?id=${row.productId}&variantId=${row.variantId}${godown ? `&godown=${godown}` : ""}`) },
        { label: "Transfer to another godown", onPress: () => go(`/product/transfer?variantId=${row.variantId}${godown ? `&from=${godown}` : ""}`) },
        { label: "Open product", onPress: () => go(`/product/${row.productId}`) },
      ] : []} />
      </>}>
      {levels ? load.data?.items.map((i) => (
        <Row key={i.variantId} onPress={() => setRow(i)} title={`${i.name}${i.colour ? `, ${i.colour}` : ""}`} sub={`${i.designNo} · ${i.size}${i.promised ? ` · ${inr(i.promised)} promised` : ""}${i.byGodown?.length ? ` · ${i.byGodown.map((g) => `${g.godown} ${inr(g.qty)}`).join(", ")}` : ""}`}
          right={<><Txt size={14} weight="700">{`${inr(i.onHand)} ${i.unit || ""}`.trim()}</Txt>{i.low ? <Badge label="Low" tone="warn" /> : null}</>} />
      )) : moves.rows.map((r) => (
        <Row key={r.id} title={`${r.from} to ${r.to}`} sub={`${r.number} · ${shortDate(r.date, true)} · ${r.items} item${r.items === 1 ? "" : "s"}`} onPress={r.status === "transit" ? () => void receive(r) : undefined} rightSub={r.status === "transit" ? "tap to receive" : undefined}
          right={<><Txt size={14} weight="700">{inr(r.qty)}</Txt><Badge tone={r.status === "received" ? "good" : r.status === "transit" ? "warn" : "muted"} label={r.status === "transit" ? "On the way" : r.status === "received" ? "Received" : "Cancelled"} /></>} />
      ))}
    </ListScreen>
  );
}
