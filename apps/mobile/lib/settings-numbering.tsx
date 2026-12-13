import { useState } from "react";
import { View } from "react-native";
import type { NumberingSeries } from "@dhagabook/shared";
import { api } from "./client";
import { friendlyError } from "./errors";
import { useLoad } from "./hooks";
import { NUMBERING_NAMES, NUMBERING_ORDER, prefixOf } from "./settings-logic";
import { Async, Button, Card, Chips, Field, Note, Txt, t } from "./ui";

/** Prefix, next number and yearly restart for each document, as on web. Saved per row. */
export function NumberingSection() {
  const list = useLoad(() => api.get<NumberingSeries[]>("/numbering"));
  const [msg, setMsg] = useState<{ bad: boolean; text: string } | null>(null);
  async function save(id: string, b: { pattern?: string; resetFy?: boolean; next?: number }) {
    setMsg(null);
    try { await api.patch(`/numbering/${id}`, b); setMsg({ bad: false, text: b.pattern ? "Saved. New documents use the new prefix; numbers already issued are not changed. Keep one running series for GST." : "Saved." }); } catch (x) { setMsg({ bad: true, text: friendlyError(x) }); }
    list.reload();
  }
  return (
    <>
      <Note>How the numbers on your bills, challans and payments look. GST law needs invoice numbers in a running sequence.</Note>
      {msg ? <Note bad={msg.bad}>{msg.text}</Note> : null}
      <Async load={list}>{(all) => (
        <>{all.filter((n) => n.book === "gst" && NUMBERING_ORDER.includes(n.docType)).sort((a, b) => NUMBERING_ORDER.indexOf(a.docType) - NUMBERING_ORDER.indexOf(b.docType)).map((n) => <SeriesCard key={`${n.id}:${n.pattern}:${n.next}:${n.resetFy}`} n={n} onSave={save} />)}</>
      )}</Async>
    </>
  );
}

function SeriesCard({ n, onSave }: { n: NumberingSeries; onSave: (id: string, b: { pattern?: string; resetFy?: boolean; next?: number }) => Promise<void> }) {
  const [prefix, setPrefix] = useState(prefixOf(n.pattern));
  const [next, setNext] = useState(String(n.next).padStart(4, "0"));
  const rest = n.pattern.slice(prefixOf(n.pattern).length);
  const changed = (prefix.trim() !== "" && prefix !== prefixOf(n.pattern)) || (Number(next) > 0 && Number(next) !== n.next);
  return (
    <Card title={NUMBERING_NAMES[n.docType] ?? n.docType}>
      <View style={{ flexDirection: "row", gap: 10 }}>
        <View style={{ flex: 1 }}><Field label="Prefix" value={prefix} onChangeText={setPrefix} maxLength={12} autoCapitalize="characters" /></View>
        <View style={{ flex: 1 }}><Field label="Next number" value={next} onChangeText={(x) => setNext(x.replace(/\D/g, ""))} keyboardType="number-pad" /></View>
      </View>
      <Txt size={13} tone={t.muted}>Looks like {n.preview}</Txt>
      <Chips value={n.resetFy ? "yes" : "no"} onChange={(v) => void onSave(n.id, { resetFy: v === "yes" })} items={[{ value: "yes", label: "Restart each year" }, { value: "no", label: "Keep running" }]} />
      {changed ? <Button label="Save number" onPress={() => void onSave(n.id, { ...(prefix.trim() && prefix !== prefixOf(n.pattern) ? { pattern: prefix + rest } : {}), ...(Number(next) > 0 && Number(next) !== n.next ? { next: Number(next) } : {}) })} /> : null}
    </Card>
  );
}
