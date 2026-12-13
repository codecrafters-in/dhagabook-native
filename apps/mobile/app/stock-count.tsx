import { useEffect, useState } from "react";
import { View } from "react-native";
import { roundQty, type CountDetail, type CountLine, type CountSummary, type MasterItem } from "@dhagabook/shared";
import { api } from "../lib/client";
import { useLoad } from "../lib/hooks";
import { friendlyError } from "../lib/errors";
import { inr, shortDate } from "../lib/format";
import { ConfirmSheet } from "../lib/sheets";
import { Select, Stepper } from "../lib/ui-forms";
import { SearchBar } from "../lib/ui-items";
import { Async, Badge, Button, Card, Chips, Empty, Note, Row, Screen, Txt, t } from "../lib/ui";

const label = (l: CountLine) => `${l.name}${l.colour ? `, ${l.colour}` : ""} ${l.size}`;

/** Physical stock count: start for a godown, enter what you counted (or scan), review differences, apply. Same endpoints as the web Stock count page. */
export default function StockCount() {
  const godowns = useLoad(() => api.get<MasterItem[]>("/masters/godowns").then((g) => g.filter((x) => !x.archived)));
  const list = useLoad(() => api.get<CountSummary[]>("/stock/counts"));
  const [cnt, setCnt] = useState<CountDetail | null>(null);
  const [g, setG] = useState("");
  const [msg, setMsg] = useState(""); const [bad, setBad] = useState(false);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState("");
  const [discard, setDiscard] = useState(false); const [apply, setApply] = useState(false);
  useEffect(() => { if (!g && godowns.data?.[0]) setG(godowns.data[0].id); }, [godowns.data, g]);
  const fail = (x: unknown) => { setBad(true); setMsg(friendlyError(x)); };
  const ok = (m: string) => { setBad(false); setMsg(m); };

  const open = async (id: string) => { setMsg(""); try { setCnt(await api.get<CountDetail>(`/stock/counts/${id}`)); } catch (x) { fail(x); } };
  async function start() {
    setBusy(true); setMsg("");
    try { setCnt(await api.post<CountDetail>("/stock/counts", { godownId: g })); list.reload(); }
    catch (x) { const have = (list.data ?? []).find((c) => c.status === "open" && c.godownId === g); if (have) await open(have.id); else fail(x); }
    finally { setBusy(false); }
  }
  const leave = () => { setCnt(null); list.reload(); };
  async function put(l: CountLine, v: number | null) { try { setCnt(await api.put<CountDetail>(`/stock/counts/${cnt!.id}/line`, { variantId: l.variantId, counted: v })); } catch (x) { fail(x); } }
  async function scan(code: string) { try { const r = await api.post<{ detail: CountDetail; message: string }>(`/stock/counts/${cnt!.id}/scan`, { code }); setCnt(r.detail); ok(r.message); setQ(""); } catch (x) { fail(x); } }

  if (!cnt) {
    return (
      <Screen title="Stock count" back="/menu" refresh={list}>
        <Card title="Start a count">
          <Txt size={13} tone={t.muted}>Pick the godown. Each godown can have its own count open. The system stock is frozen as the starting point.</Txt>
          <Async load={godowns}>{(gl) => <Select label="Godown" value={g} onChange={setG} options={gl.map((x) => ({ value: x.id, label: `${x.name}${(list.data ?? []).some((c) => c.status === "open" && c.godownId === x.id) ? " (count open)" : ""}` }))} />}</Async>
          <Button label="Start count" onPress={() => void start()} busy={busy} disabled={!g} />
        </Card>
        {msg ? <Note bad={bad}>{msg}</Note> : null}
        <Txt size={16} weight="700">Counts</Txt>
        <Async load={list}>{(rows) => rows.length === 0 ? <Empty title="No counts yet" hint="Start one above." /> : rows.map((c, i) => (
          <Row key={c.id} first={i === 0} onPress={() => void open(c.id)} title={`${c.number} · ${c.godown}`} sub={`${shortDate(c.createdAt.slice(0, 10), true)} · counted ${c.counted} of ${c.total}`} right={<Badge tone={c.status === "open" ? "warn" : c.status === "posted" ? "good" : "muted"} label={c.status === "open" ? "Open" : c.status === "posted" ? "Applied" : "Discarded"} />} />
        ))}</Async>
      </Screen>
    );
  }

  const lines = cnt.lines;
  const isOpen = cnt.status === "open";
  const done = lines.filter((l) => l.counted !== null);
  const diffs = done.filter((l) => l.counted !== l.system);
  const needle = q.trim().toLowerCase();
  const shown = lines.filter((l) => !needle || `${label(l)} ${l.sku} ${l.rolls.join(" ")}`.toLowerCase().includes(needle));
  return (
    <Screen title={`Count ${cnt.number}`} back="/stock-count" refresh={undefined}
      bottom={isOpen ? <View style={{ flexDirection: "row", gap: 10, padding: 12, borderTopWidth: 1, borderTopColor: t.line, backgroundColor: t.surface }}>
        <View style={{ flex: 1 }}><Button kind="ghost" label="Discard" onPress={() => setDiscard(true)} /></View>
        <View style={{ flex: 2 }}><Button label={`Review ${diffs.length} difference${diffs.length === 1 ? "" : "s"}`} onPress={() => setApply(true)} disabled={done.length === 0} /></View>
      </View> : undefined}>
      <Txt size={13} tone={t.muted}>{cnt.godown} · counted {done.length} of {lines.length} · {diffs.length} differ{!isOpen ? ` · ${cnt.status === "posted" ? "applied" : "discarded"}` : ""}</Txt>
      {isOpen ? <Chips value="" onChange={(v) => { if (v === "refresh") void api.post<CountDetail>(`/stock/counts/${cnt.id}/refresh`, {}).then((d) => { setCnt(d); ok("Items that gained stock since the count started were added."); }, fail); }} items={[{ value: "refresh", label: "Add new stock" }]} /> : null}
      <SearchBar value={q} onChange={setQ} placeholder="Type or scan a roll number or item, then press Enter" />
      {isOpen && needle ? <Button kind="ghost" label={`Count "${q.trim()}" by code`} onPress={() => void scan(q.trim())} /> : null}
      {msg ? <Note bad={bad}>{msg}</Note> : null}
      {shown.length === 0 ? <Empty title={lines.length ? "Nothing matches" : "No stock in this godown to count"} /> : shown.map((l) => {
        const d = l.counted === null ? null : roundQty(l.counted - l.system);
        return (
          <View key={l.variantId} style={{ borderTopWidth: 1, borderTopColor: t.line, paddingVertical: 10, gap: 6 }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
              <View style={{ flex: 1 }}><Txt size={14} weight="600">{label(l)}</Txt><Txt size={12} tone={t.muted}>{l.rolls.length ? l.rolls.join(", ") : "Lot"} · system {inr(l.system)}{l.unit ? ` ${l.unit}` : ""}</Txt></View>
              {d !== null ? <Txt size={14} weight="700" tone={d === 0 ? t.receive.text : d > 0 ? t.primary : t.alert}>{d === 0 ? "Match" : `${d > 0 ? "+" : ""}${inr(d)}`}</Txt> : null}
            </View>
            {isOpen ? (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Stepper value={l.counted ?? 0} onChange={(n) => void put(l, n)} step={1} />
                <Button kind="ghost" label="Same" onPress={() => void put(l, l.system)} />
              </View>
            ) : null}
          </View>
        );
      })}
      <ConfirmSheet visible={apply} onClose={() => setApply(false)} danger={false} title="Review before applying" confirmLabel={diffs.length ? "Confirm and change the stock" : "Nothing differs"}
        message={diffs.length ? `${diffs.map((l) => `${label(l)}: ${inr(l.system)} to ${inr(l.counted!)}`).slice(0, 12).join("\n")}${diffs.length > 12 ? `\n...and ${diffs.length - 12} more` : ""}\n\nItems you did not count are left as they are.` : "Nothing will change."}
        onConfirm={async () => { if (!diffs.length) return; await api.post(`/stock/counts/${cnt.id}/post`, {}); ok(`Applied ${diffs.length} difference${diffs.length === 1 ? "" : "s"} to the stock.`); leave(); }} />
      <ConfirmSheet visible={discard} onClose={() => setDiscard(false)} title="Discard this count?" message={`${cnt.number} closes without changing any stock. You can start a new count after.`} confirmLabel="Discard count"
        onConfirm={async () => { await api.post(`/stock/counts/${cnt.id}/discard`, {}); ok("Count discarded. The stock was not changed."); leave(); }} />
    </Screen>
  );
}
