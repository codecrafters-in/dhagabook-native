import { useState } from "react";
import { Pressable, View } from "react-native";
import { shared, type BundleRow } from "./doc-bundle-logic";
import { inr, rupees } from "./format";
import { Ico } from "./icons";
import { Qty, Sheet } from "./ui-sales";
import { Button, Field, Txt, t } from "./ui";

/** Goods inside a bundle, on a sale or on a purchase. */
export interface PackPart { variantId: string; name?: string; label: string; colour?: string; size?: string; qty: number; rate: number; discPct: number; taxPct: number; /** Left out when buying: stock does not limit what comes in. */ stock?: number | null }
type PackPatch = Partial<Pick<PackPart, "rate" | "discPct" | "taxPct">>;
const pcs = (n: number) => `${inr(n)} pc${n === 1 ? "" : "s"}`;
const lacks = (l: PackPart) => l.stock != null && l.qty > l.stock;

/** A bundle on the bill as one row. Tap the name for its price and what is inside. */
export function BundleLine({ row, first, buying, amount, amountSub, onOpen, onCount }: { row: BundleRow<PackPart>; first: boolean; buying?: boolean; amount: number; amountSub?: string; onOpen: () => void; onCount: (n: number) => void }) {
  const { b, parts, per } = row, rate = shared(parts, (l) => l.rate), disc = shared(parts, (l) => l.discPct), short = buying ? 0 : parts.filter(lacks).length;
  return (
    <View style={{ borderTopWidth: first ? 0 : 1, borderTopColor: t.line, paddingTop: first ? 0 : 10, gap: 8 }}>
      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
        <Pressable accessibilityRole="button" accessibilityLabel={`Edit ${b.name}`} onPress={onOpen} style={{ flex: 1, minHeight: 44, justifyContent: "center", gap: 2 }}>
          <Txt size={15} weight="700">{b.name}</Txt>
          <Txt size={12} tone={t.muted}>{`Bundle of ${inr(per)} · ${pcs(per * b.count)} in all`}</Txt>
          <Txt size={13} tone={t.muted}>{`${rate == null ? "Mixed prices" : `${rupees(rate)} each`}${disc ? ` · ${disc}% off` : ""}`}</Txt>
          {short ? <Txt size={12} tone={t.alert}>{`Not enough stock of ${short} ${short === 1 ? "size" : "sizes"}`}</Txt> : null}
        </Pressable>
        <Pressable accessibilityLabel={`Remove ${b.name}`} accessibilityRole="button" onPress={() => onCount(0)} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center", marginRight: -8 }}><Ico n="close" size={18} color={t.muted} /></Pressable>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Qty value={b.count} onChange={(n) => onCount(Math.max(1, Math.floor(n)))} />
        <View style={{ alignItems: "flex-end" }}>
          <Txt size={16} weight="700">{rupees(amount)}</Txt>
          {amountSub ? <Txt size={11} tone={t.muted}>{amountSub}</Txt> : null}
        </View>
      </View>
    </View>
  );
}

interface SheetProps { buying?: boolean; onPatch: (ids: ReadonlySet<string>, p: PackPatch) => void; onRemove: () => void; onClose: () => void }

/** Price and discount for everything in the bundle, and the list of what is inside. */
export function BundleLineSheet({ row, ...p }: SheetProps & { row: BundleRow<PackPart> | null }) {
  return (
    <Sheet visible={!!row} title={row?.b.name} onClose={p.onClose} footer={<Button label="Done" onPress={p.onClose} />}>
      {row ? <Inside key={row.b.id} row={row} {...p} /> : null}
    </Sheet>
  );
}

function Inside({ row, buying, onPatch, onRemove, onClose }: SheetProps & { row: BundleRow<PackPart> }) {
  const text = (n: number | null) => (n == null ? "" : String(n)), num = (v: string) => Number(v.replace(/,/g, ""));
  const [rate, setRate] = useState(text(shared(row.parts, (l) => l.rate))), [disc, setDisc] = useState(text(shared(row.parts, (l) => l.discPct) || null)), [tax, setTax] = useState(text(shared(row.parts, (l) => l.taxPct)));
  const ids = new Set(row.parts.map((l) => l.variantId));
  return (
    <>
      <Field label={buying ? "Cost per piece (Rs)" : "Price per piece (Rs)"} value={rate} onChangeText={(v) => { setRate(v); if (v.trim() && num(v) >= 0) onPatch(ids, { rate: num(v) }); }} keyboardType="decimal-pad" placeholder="Mixed prices" />
      <Field label="Discount (%)" value={disc} onChangeText={(v) => { setDisc(v); onPatch(ids, { discPct: Math.min(buying ? 99.99 : 100, Math.max(0, num(v) || 0)) }); }} keyboardType="decimal-pad" placeholder="0" />
      {buying ? <Field label="GST (%)" value={tax} onChangeText={(v) => { setTax(v); if (v.trim() && num(v) >= 0) onPatch(ids, { taxPct: Math.min(100, num(v)) }); }} keyboardType="decimal-pad" placeholder="Mixed" /> : null}
      <Txt size={13} weight="600" tone={t.muted}>{`Inside ${row.b.count === 1 ? "this bundle" : `these ${row.b.count} bundles`}`}</Txt>
      {row.parts.map((l) => (
        <View key={l.variantId} style={{ flexDirection: "row", justifyContent: "space-between", gap: 10 }}>
          <View style={{ flex: 1 }}><Txt size={13}>{[l.name || l.label, l.colour, l.size].filter(Boolean).join(" · ")}</Txt>{!buying && lacks(l) ? <Txt size={12} tone={t.alert}>{`Only ${inr(l.stock!)} in stock`}</Txt> : null}</View>
          <Txt size={13} weight="600">{pcs(l.qty)}</Txt>
        </View>
      ))}
      <Button kind="danger" label="Remove this bundle" onPress={() => { onClose(); onRemove(); }} />
    </>
  );
}
