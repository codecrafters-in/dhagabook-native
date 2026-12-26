import { useState } from "react";
import { Pressable, View } from "react-native";
import { roundQty, type DocBundle, type SalesItem } from "@dhagabook/shared";
import { BundleLine, BundleLineSheet } from "./bundle-line";
import { api } from "./client";
import { billRows } from "./doc-bundle-logic";
import { useDebounced, useLoad } from "./hooks";
import { inr, rupees } from "./format";
import { Ico } from "./icons";
import { groupItems, type PLine } from "./purchase-calc";
import { SheetFrame, Stepper } from "./ui-forms";
import { Button, Card, Field, Note, Txt, t } from "./ui";

export const lineFromItem = (i: SalesItem, qty: number): PLine => ({ variantId: i.variantId, label: i.label, designNo: i.designNo, name: i.name, colour: i.colour, size: i.size, sku: i.sku, unit: i.unit, qty, rate: i.rate, taxPct: i.taxPct, discPct: 0, cessPct: 0 });
const sub = (i: { colour: string; size: string; sku: string }) => [i.colour, i.size].filter(Boolean).join(" · ") || i.sku;

/**
 * Add items: search, and type the quantity right in the list. A product with colours and sizes opens its variants
 * so several quantities can be entered at once. Changes apply to the bill straight away; Done just closes.
 */
export function ItemPicker({ visible, onClose, vendorId, lines, onSet }: { visible: boolean; onClose: () => void; vendorId?: string; lines: PLine[]; onSet: (i: SalesItem, qty: number) => void }) {
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const [open, setOpen] = useState<string | null>(null);
  const list = useLoad(() => (visible ? api.get<SalesItem[]>("/sales/items", { q: dq, purchase: 1, partyId: vendorId }) : Promise.resolve([] as SalesItem[])), [dq, visible, vendorId]);
  const qtyOf = (id: string) => lines.find((l) => l.variantId === id)?.qty ?? 0;
  const groups = groupItems(list.data ?? []);
  const picked = lines.length;
  return (
    <SheetFrame visible={visible} title="Add items" onClose={onClose}>
      <Field value={q} onChangeText={setQ} placeholder="Search product, design no or barcode" autoFocus returnKeyType="search" />
      {list.loading && !list.data ? <Note>Loading products...</Note> : null}
      {list.error ? <Note bad>{list.error.message}</Note> : null}
      {groups.map((g) => {
        const single = g.variants.length === 1 ? g.variants[0]! : null;
        const total = g.variants.reduce((a, v) => a + qtyOf(v.variantId), 0);
        const isOpen = open === g.key;
        return (
          <View key={g.key} style={{ borderTopWidth: 1, borderTopColor: t.line, paddingVertical: 8, gap: 8 }}>
            <View style={{ minHeight: 48, flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Pressable accessibilityRole="button" disabled={!!single} onPress={() => setOpen(isOpen ? null : g.key)} style={{ flex: 1, minHeight: 48, justifyContent: "center" }}>
                <Txt size={15} weight="600">{g.designNo ? `${g.designNo} ` : ""}{g.name}</Txt>
                <Txt size={12} tone={t.muted}>{single ? `${sub(single)} · cost ${rupees(single.rate)}` : `${g.variants.length} colours and sizes${total > 0 ? ` · ${inr(total)} added` : ""}`}</Txt>
              </Pressable>
              {single ? <Stepper value={qtyOf(single.variantId)} onChange={(n) => onSet(single, n)} /> : <Pressable accessibilityLabel={isOpen ? "Hide variants" : "Show variants"} onPress={() => setOpen(isOpen ? null : g.key)} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}><Ico n="chevron" size={18} color={t.muted} /></Pressable>}
            </View>
            {isOpen ? g.variants.map((v) => (
              <View key={v.variantId} style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingLeft: 10 }}>
                <View style={{ flex: 1 }}><Txt size={14} weight="500">{sub(v)}</Txt><Txt size={12} tone={t.muted}>cost {rupees(v.rate)} · stock {inr(v.stock)}</Txt></View>
                <Stepper value={qtyOf(v.variantId)} onChange={(n) => onSet(v, n)} />
              </View>
            )) : null}
          </View>
        );
      })}
      {list.data && groups.length === 0 ? <Note>No product found. Add it from the Stock tab first.</Note> : null}
      <Button label={picked ? `Done, ${picked} item${picked === 1 ? "" : "s"} added` : "Close"} onPress={onClose} />
    </SheetFrame>
  );
}

/** The lines of a bill or order: tap a field to change quantity, cost, discount; remove with the X. Shows the GST of each line. With `packs`, a bundle is one row and only goods outside bundles have their own. */
export function LinesEditor({ lines, onChange, onAdd, withDisc, amounts, packs }: { lines: PLine[]; onChange: (next: PLine[]) => void; onAdd: () => void; withDisc?: boolean; amounts?: number[]; packs?: { bundles: DocBundle[]; onCount: (i: number, n: number) => void; onAdd: () => void } }) {
  const patch = (id: string, p: Partial<PLine>) => onChange(lines.map((l) => (l.variantId === id ? { ...l, ...p } : l)));
  const num = (s: string) => (Number.isFinite(Number(s.replace(/,/g, ""))) ? Number(s.replace(/,/g, "")) : 0);
  const [open, setOpen] = useState<number | null>(null);
  const rows = billRows(lines, packs?.bundles ?? []);
  /** The part of a line's amount that belongs to `qty` of it. */
  const share = (id: string, qty: number) => { const i = lines.findIndex((l) => l.variantId === id), l = lines[i]!; return ((amounts?.[i] ?? l.qty * l.rate) * qty) / (l.qty || 1); };
  /** What is inside a bundle stays when the loose pieces are taken off. */
  const setLoose = (id: string, qty: number, inside: number) => (qty + inside <= 0 ? onChange(lines.filter((x) => x.variantId !== id)) : patch(id, { qty: roundQty(Math.max(0, qty) + inside) }));
  return (
    <Card title="Items" action={undefined}>
      {rows.packs.map((r, i) => <BundleLine key={`${r.b.id}${i}`} row={r} first={i === 0} buying amount={r.parts.reduce((a, l) => a + share(l.variantId, l.qty), 0)} onOpen={() => setOpen(i)} onCount={(n) => packs?.onCount(i, n)} />)}
      {lines.length === 0 ? <Note>No items yet. Add products with the button below.</Note> : rows.loose.map(({ line: l, inside }, i) => (
        <View key={l.variantId} style={{ gap: 8, paddingTop: i || rows.packs.length ? 10 : 0, borderTopWidth: i || rows.packs.length ? 1 : 0, borderTopColor: t.line }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <View style={{ flex: 1 }}><Txt size={15} weight="600">{l.label}</Txt><Txt size={12} tone={t.muted}>{l.sku} · GST {l.taxPct}%</Txt></View>
            <Txt size={14} weight="700">{rupees(share(l.variantId, l.qty))}</Txt>
            <Pressable accessibilityLabel={`Remove ${l.label}`} onPress={() => setLoose(l.variantId, 0, inside)} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}><Ico n="close" size={18} color={t.muted} /></Pressable>
          </View>
          <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 8, flexWrap: "wrap" }}>
            <View style={{ gap: 4 }}><Txt size={12} weight="600" tone={t.muted}>Qty{l.unit ? ` (${l.unit})` : ""}</Txt><Stepper value={l.qty} onChange={(n) => setLoose(l.variantId, n, inside)} /></View>
            <View style={{ width: 92 }}><Field label="Cost" value={String(l.rate)} onChangeText={(x) => patch(l.variantId, { rate: Math.max(0, num(x)) })} keyboardType="decimal-pad" /></View>
            {withDisc ? <View style={{ width: 70 }}><Field label="Disc %" value={l.discPct ? String(l.discPct) : ""} placeholder="0" onChangeText={(x) => patch(l.variantId, { discPct: Math.min(99.99, Math.max(0, num(x))) })} keyboardType="decimal-pad" /></View> : null}
            {withDisc ? <View style={{ width: 70 }}><Field label="Cess %" value={l.cessPct ? String(l.cessPct) : ""} placeholder="0" onChangeText={(x) => patch(l.variantId, { cessPct: Math.min(100, Math.max(0, num(x))) })} keyboardType="decimal-pad" /></View> : null}
            <View style={{ width: 64 }}><Field label="GST %" value={String(l.taxPct)} onChangeText={(x) => patch(l.variantId, { taxPct: Math.min(100, Math.max(0, num(x))) })} keyboardType="decimal-pad" /></View>
          </View>
        </View>
      ))}
      <Button kind={lines.length ? "ghost" : "primary"} label="Add items" onPress={onAdd} />
      {packs ? <Button kind="ghost" icon="layers" label="Add from bundle" onPress={packs.onAdd} /> : null}
      <BundleLineSheet row={open == null ? null : rows.packs[open] ?? null} buying onPatch={(ids, p) => onChange(lines.map((l) => (ids.has(l.variantId) ? { ...l, ...p } : l)))} onRemove={() => packs?.onCount(open ?? 0, 0)} onClose={() => setOpen(null)} />
    </Card>
  );
}
