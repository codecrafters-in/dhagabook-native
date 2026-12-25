import { useState } from "react";
import { Pressable, View } from "react-native";
import type { MasterItem, ProductDetail, ProductPage } from "@dhagabook/shared";
import { api } from "./client";
import { friendlyError } from "./errors";
import { useDebounced, useLoad } from "./hooks";
import { Ico } from "./icons";
import { colourHex } from "./product-colours";
import { SheetFrame } from "./ui-forms";
import { MultiChips } from "./ui-items";
import { Button, Field, Note, Row, Txt, t } from "./ui";

/** A field that opens a search over the designs. `onCustom` adds a first choice for a piece that is only a name. */
export function DesignPick({ label, value, hide = [], onPick, onCustom }: { label: string; value: string; /** Designs already used. */ hide?: string[]; onPick: (p: ProductDetail) => void; onCustom?: () => void }) {
  const [open, setOpen] = useState(false), [q, setQ] = useState(""), dq = useDebounced(q.trim()), [err, setErr] = useState("");
  const hits = useLoad(() => (open ? api.get<ProductPage>("/products", { q: dq || undefined, limit: 20 }).then((p) => p.items) : Promise.resolve([])), [dq, open]);
  const close = () => { setOpen(false); setQ(""); setErr(""); };
  const pick = async (id: string) => { setErr(""); try { onPick(await api.get<ProductDetail>(`/products/${id}`)); close(); } catch (x) { setErr(friendlyError(x)); } };
  return (
    <View style={{ gap: 6 }}>
      <Txt size={13} weight="600" tone={t.muted}>{label}</Txt>
      <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={() => setOpen(true)} style={{ minHeight: 48, borderRadius: 14, borderWidth: 1, borderColor: t.line, backgroundColor: t.surface, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Txt size={15} tone={value ? t.ink : t.muted} style={{ flex: 1 }}>{value || "Search a design"}</Txt><Ico n="search" size={18} color={t.muted} />
      </Pressable>
      <SheetFrame visible={open} title={label} onClose={close}>
        <Field value={q} onChangeText={setQ} placeholder="Search a design" />
        {onCustom ? <Row first title="Custom piece" sub="Only a name, like Lace or Packing. No stock." onPress={() => { onCustom(); close(); }} /> : null}
        {(hits.data ?? []).filter((p) => !hide.includes(p.id)).map((p) => <Row key={p.id} title={`${p.designNo} · ${p.name}`} onPress={() => void pick(p.id)} />)}
        {hits.data && !hits.loading && hits.data.length === 0 ? <Note>No design found.</Note> : null}
        {err || hits.error ? <Note bad>{err || hits.error?.message}</Note> : null}
      </SheetFrame>
    </View>
  );
}

/** Colours or sizes to tick, with a box to add a new one. */
export function MasterPick({ kind, label, items, picked, onPicked, onItems }: { kind: "sizes" | "colours"; label: string; items: MasterItem[]; picked: string[]; onPicked: (v: string[]) => void; onItems: (v: MasterItem[]) => void }) {
  const [name, setName] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  async function add() {
    const n = name.trim(); if (!n) return;
    setBusy(true); setErr("");
    try {
      const have = items.find((x) => x.name.toLowerCase() === n.toLowerCase());
      const it = have ?? (await api.post<MasterItem>(`/masters/${kind}`, kind === "colours" ? { name: n, hex: colourHex(n) ?? "#2E8B7A" } : { name: n }));
      if (!have) onItems([...items, it]);
      if (!picked.includes(it.id)) onPicked([...picked, it.id]);
      setName("");
    } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); }
  }
  return (
    <View style={{ gap: 8 }}>
      <Txt size={13} weight="600" tone={t.muted}>{label}</Txt>
      {items.length ? <MultiChips items={items.map((c) => ({ value: c.id, label: c.name, ...(kind === "colours" ? { hex: (c.hex as string | null) ?? "#DCE8E1" } : {}) }))} picked={picked} onChange={onPicked} /> : null}
      <View style={{ flexDirection: "row", gap: 8 }}>
        <View style={{ flex: 1 }}><Field value={name} onChangeText={setName} placeholder={kind === "colours" ? "New colour" : "New size"} maxLength={40} autoCapitalize="words" /></View>
        <View style={{ width: 84 }}><Button kind="ghost" label="Add" onPress={() => void add()} busy={busy} disabled={!name.trim()} /></View>
      </View>
      {err ? <Note bad>{err}</Note> : null}
    </View>
  );
}
