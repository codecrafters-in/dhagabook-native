import { useState } from "react";
import { View } from "react-native";
import type { NumberingSeries } from "@dhagabook/shared";
import { api } from "./client";
import { friendlyError } from "./errors";
import { useLoad } from "./hooks";
import { NUMBERING_NAMES, NUMBERING_ORDER, prefixOf } from "./settings-logic";
import { Intro, Told, useMayEdit, type Msg } from "./settings-ui";
import { Async, Button, Card, Field, Note, Row } from "./ui";
import { SheetFrame } from "./ui-forms";
import { Toggle } from "./ui-items";

const nameOf = (n: NumberingSeries): string => NUMBERING_NAMES[n.docType] ?? n.docType;
/** Prefix, next number and yearly restart for each document, as on web. */
export function NumberingSection() {
  const list = useLoad(() => api.get<NumberingSeries[]>("/numbering")), edit = useMayEdit(), [pick, setPick] = useState<NumberingSeries | null>(null), [msg, setMsg] = useState<Msg>(null);
  return (
    <>
      <Intro>How the numbers on your bills, challans and payments look. GST law needs invoice numbers in a running sequence.</Intro>
      <Told msg={msg} />
      <Async load={list}>{(all) => (
        <Card>{all.filter((n) => n.book === "gst" && NUMBERING_ORDER.includes(n.docType)).sort((a, b) => NUMBERING_ORDER.indexOf(a.docType) - NUMBERING_ORDER.indexOf(b.docType)).map((n, i) => (
          <Row key={n.id} first={i === 0} title={nameOf(n)} sub={`Next: ${n.preview}`} next={edit} onPress={edit ? () => { setMsg(null); setPick(n); } : undefined} />
        ))}</Card>
      )}</Async>
      {pick ? <SeriesSheet n={pick} onClose={() => setPick(null)} onSaved={(text) => { setPick(null); setMsg({ bad: false, text }); list.reload(); }} /> : null}
    </>
  );
}

function SeriesSheet({ n, onClose, onSaved }: { n: NumberingSeries; onClose: () => void; onSaved: (text: string) => void }) {
  const was = prefixOf(n.pattern), [prefix, setPrefix] = useState(was), [next, setNext] = useState(String(n.next)), [resetFy, setReset] = useState(n.resetFy), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  async function save() {
    if (!prefix.trim()) return setErr("Enter the prefix.");
    if (!(Number(next) > 0)) return setErr("Enter the next number.");
    const b = { ...(prefix !== was ? { pattern: prefix + n.pattern.slice(was.length) } : {}), ...(Number(next) !== n.next ? { next: Number(next) } : {}), ...(resetFy !== n.resetFy ? { resetFy } : {}) };
    if (Object.keys(b).length === 0) return onClose();
    setBusy(true); setErr("");
    try { await api.patch(`/numbering/${n.id}`, b); onSaved(b.pattern ? "Saved. New documents use the new prefix; numbers already given are not changed." : "Saved."); } catch (x) { setErr(friendlyError(x)); setBusy(false); }
  }
  return (
    <SheetFrame visible title={nameOf(n)} onClose={onClose}>
      <View style={{ flexDirection: "row", gap: 10 }}>
        <View style={{ flex: 1 }}><Field label="Prefix" value={prefix} onChangeText={setPrefix} maxLength={12} autoCapitalize="characters" /></View>
        <View style={{ flex: 1 }}><Field label="Next number" value={next} onChangeText={(x) => setNext(x.replace(/\D/g, ""))} keyboardType="number-pad" /></View>
      </View>
      <Note>Now it looks like {n.preview}</Note>
      <Toggle label="Start again each year" hint="From 1, when the financial year changes" value={resetFy} onChange={setReset} />
      {err ? <Note bad>{err}</Note> : null}
      <Button label="Save" busy={busy} onPress={() => void save()} />
    </SheetFrame>
  );
}
