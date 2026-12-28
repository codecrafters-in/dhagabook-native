import { useState } from "react";
import { Pressable, View } from "react-native";
import { roundQty, type DocBundle, type SalesItem } from "@dhagabook/shared";
import { BundleLine, BundleLineSheet } from "./bundle-line";
import { useAccess } from "./access";
import { api } from "./client";
import { NewItemSheet } from "./new-item";
import { AddPill, AddQty, PickRow, VariantRows } from "./pick-items";
import { billRows } from "./doc-bundle-logic";
import { useDebounced, useLoad } from "./hooks";
import { rupees } from "./format";
import { Ico } from "./icons";
import { groupItems, type PLine } from "./purchase-calc";
import { SheetFrame, Stepper } from "./ui-forms";
import { NumField } from "./ui-sales";
import { Button, Card, Field, Note, Txt, t } from "./ui";

export const lineFromItem = (i: SalesItem, qty: number): PLine => ({ variantId: i.variantId, label: i.label, designNo: i.designNo, name: i.name, colour: i.colour, size: i.size, sku: i.sku, unit: i.unit, qty, rate: i.rate, taxPct: i.taxPct, discPct: 0, cessPct: 0 });

/**
 * Add items: every product has the same Add button. With colours and sizes it opens them under the product,
 * so several can be added at once. Changes apply to the bill straight away; Done just closes.
 */
export function ItemPicker({ visible, onClose, vendorId, lines, onSet }: { visible: boolean; onClose: () => void; vendorId?: string; lines: PLine[]; onSet: (i: SalesItem, qty: number) => void }) {
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const [open, setOpen] = useState<string | null>(null), [making, setMaking] = useState(false), create = useAccess().can("products", "create");
  const list = useLoad(() => (visible ? api.get<SalesItem[]>("/sales/items", { q: dq, purchase: 1, partyId: vendorId }) : Promise.resolve([] as SalesItem[])), [dq, visible, vendorId]);
  const qtyOf = (id: string) => lines.find((l) => l.variantId === id)?.qty ?? 0;
  const groups = groupItems(list.data ?? []);
  const picked = lines.length;
  // Two sheets cannot be open together: the new item takes the place of the list until it is saved or closed.
  if (visible && making) return <NewItemSheet visible name={q} buying partyId={vendorId} onClose={() => setMaking(false)} onAdded={(i) => { onSet(i, 1); setQ(""); list.reload(); }} />;
  return (
    <SheetFrame visible={visible} title="Add items" onClose={onClose}
      top={<Field value={q} onChangeText={setQ} placeholder="Search product, design no or barcode" autoFocus returnKeyType="search" />}
      footer={<Button label={picked ? `Done, ${picked} item${picked === 1 ? "" : "s"} added` : "Close"} onPress={onClose} />}>
      {create ? <Button kind="ghost" icon="plus" label={q.trim() ? `New item "${q.trim()}"` : "New item"} onPress={() => setMaking(true)} /> : null}
      {list.loading && !list.data ? <Note>Loading products...</Note> : null}
      {list.error ? <Note bad>{list.error.message}</Note> : null}
      {groups.map((g) => {
        const single = g.variants.length === 1 ? g.variants[0]! : null;
        const total = g.variants.reduce((a, v) => a + qtyOf(v.variantId), 0);
        const isOpen = open === g.key;
        return (
          <PickRow key={g.key} name={g.name} code={g.designNo} items={g.variants} added={total}
            right={single ? <AddQty name={g.name || g.designNo} value={total} onChange={(n) => onSet(single, n)} /> : <AddPill name={g.name || g.designNo} added={total} open={isOpen} onPress={() => setOpen(isOpen ? null : g.key)} />}>
            {isOpen ? <VariantRows items={g.variants} qtyOf={qtyOf} onSet={onSet} buying /> : null}
          </PickRow>
        );
      })}
      {list.data && groups.length === 0 ? <Note>{create ? "Not found. Add it as a new item above." : "No product found."}</Note> : null}
    </SheetFrame>
  );
}

/** The lines of a bill or order: tap a field to change quantity, cost, discount; remove with the X. Shows the GST of each line. With `packs`, a bundle is one row and only goods outside bundles have their own. */
export function LinesEditor({ lines, onChange, onAdd, withDisc, amounts, packs }: { lines: PLine[]; onChange: (next: PLine[]) => void; onAdd: () => void; withDisc?: boolean; amounts?: number[]; packs?: { bundles: DocBundle[]; onCount: (i: number, n: number) => void } }) {
  const patch = (id: string, p: Partial<PLine>) => onChange(lines.map((l) => (l.variantId === id ? { ...l, ...p } : l)));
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
            <View style={{ flex: 1 }}><Txt size={15} weight="600">{l.name || l.label}</Txt><Txt size={12} tone={t.muted}>{[l.colour, l.size, l.sku, `GST ${l.taxPct}%`].filter(Boolean).join(" · ")}</Txt></View>
            <Txt size={14} weight="700">{rupees(share(l.variantId, l.qty))}</Txt>
            <Pressable accessibilityLabel={`Remove ${l.label}`} onPress={() => setLoose(l.variantId, 0, inside)} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}><Ico n="close" size={18} color={t.muted} /></Pressable>
          </View>
          <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 8, flexWrap: "wrap" }}>
            <View style={{ gap: 4 }}><Txt size={12} weight="600" tone={t.muted}>Qty{l.unit ? ` (${l.unit})` : ""}</Txt><Stepper value={l.qty} onChange={(n) => setLoose(l.variantId, n, inside)} /></View>
            <View style={{ width: 100 }}><NumField label="Price ₹" value={l.rate} onChange={(rate) => patch(l.variantId, { rate })} /></View>
            {withDisc ? <View style={{ width: 70 }}><NumField label="Disc %" value={l.discPct} max={99.99} onChange={(discPct) => patch(l.variantId, { discPct })} /></View> : null}
            {withDisc ? <View style={{ width: 70 }}><NumField label="Cess %" value={l.cessPct ?? 0} max={100} onChange={(cessPct) => patch(l.variantId, { cessPct })} /></View> : null}
            <View style={{ width: 64 }}><NumField label="GST %" value={l.taxPct} max={100} onChange={(taxPct) => patch(l.variantId, { taxPct })} /></View>
          </View>
        </View>
      ))}
      <Button kind={lines.length ? "ghost" : "primary"} label="Add items" onPress={onAdd} />
      <BundleLineSheet row={open == null ? null : rows.packs[open] ?? null} buying onPatch={(ids, p) => onChange(lines.map((l) => (ids.has(l.variantId) ? { ...l, ...p } : l)))} onRemove={() => packs?.onCount(open ?? 0, 0)} onClose={() => setOpen(null)} />
    </Card>
  );
}
