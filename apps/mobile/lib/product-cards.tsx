import { Pressable, View } from "react-native";
import type { ProductListItem } from "@dhagabook/shared";
import { inr, rupees } from "./format";
import { Ico } from "./icons";
import { stockState } from "./product-logic";
import { Thumb } from "./ui-items";
import { Txt, t } from "./ui";

interface Props { item: ProductListItem; selecting: boolean; selected: boolean; onPress: () => void; onLongPress: () => void }
const unit = (i: ProductListItem) => i.unitCode ?? "";
const LOOK = { ok: { bg: t.receive.bg, ink: t.receive.text }, low: { bg: t.pay.bg, ink: t.pay.text }, out: { bg: "#FDECEC", ink: "#A83A50" } } as const;

/** Stock in one small label: how much, coloured when it is low or finished. */
function StockPill({ item }: { item: ProductListItem }) {
  const s = stockState(item);
  if (s === "none") return null;
  const c = LOOK[s], qty = `${inr(item.stock)}${unit(item) ? ` ${unit(item)}` : ""}`;
  return <View style={{ alignSelf: "flex-start", maxWidth: "100%", borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3, backgroundColor: c.bg }}><Txt size={12} weight="600" tone={c.ink} lines={1}>{s === "out" ? "Out of stock" : s === "low" ? `Low: ${qty}` : `${qty} in stock`}</Txt></View>;
}

function Price({ item }: { item: ProductListItem }) {
  const p = item.priceWholesale || item.mrp;
  return p ? <Txt size={16} weight="700" lines={1}>{rupees(p)}{unit(item) ? <Txt size={12} tone={t.muted}>{` / ${unit(item)}`}</Txt> : null}</Txt> : <Txt size={13} tone={t.muted} style={{ lineHeight: 20 }}>No price set</Txt>;
}

/** While choosing: a round mark on the photo's corner, and the chosen photo gets a green veil. Nothing on the card moves. */
const Mark = ({ on, inset }: { on: boolean; inset: number }) => (
  <View pointerEvents="none" style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: on ? "rgba(11,107,82,0.28)" : "transparent" }}>
    <View style={{ position: "absolute", top: inset, left: inset, width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: "#FFFFFF", backgroundColor: on ? t.primary : "rgba(22,48,42,0.28)", alignItems: "center", justifyContent: "center" }}>{on ? <Ico n="check" size={14} color={t.primaryOnColor} stroke={3} /> : null}</View>
  </View>
);
/** The green line around a chosen card, drawn over it so its size stays the same. */
const Ring = ({ radius }: { radius: number }) => <View pointerEvents="none" style={{ position: "absolute", top: -1, left: -1, right: -1, bottom: -1, borderRadius: radius, borderWidth: 2, borderColor: t.primary }} />;

export function GridCard({ item, selecting, selected, onPress, onLongPress }: Props) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={item.name} accessibilityState={{ selected }} onPress={onPress} onLongPress={onLongPress} delayLongPress={350}
      style={{ flex: 1, minWidth: 0, borderWidth: 1, borderColor: t.line, borderRadius: 18, overflow: "hidden", backgroundColor: t.surface }}>
      <View><Thumb uri={item.thumbUrl} fill radius={0} />{selecting ? <Mark on={selected} inset={10} /> : null}</View>
      <View style={{ flex: 1, padding: 12, gap: 3 }}>
        <Txt size={14} weight="600" lines={2}>{item.name}</Txt>
        <Txt size={12} tone={t.muted} lines={1}>{item.designNo}</Txt>
        <Price item={item} />
        <View style={{ marginTop: "auto", paddingTop: 5 }}><StockPill item={item} /></View>
      </View>
      {selected ? <Ring radius={18} /> : null}
    </Pressable>
  );
}

export function ListCard({ item, selecting, selected, onPress, onLongPress }: Props) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={item.name} accessibilityState={{ selected }} onPress={onPress} onLongPress={onLongPress} delayLongPress={350}
      style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 10, borderWidth: 1, borderColor: t.line, borderRadius: 16, backgroundColor: t.surface }}>
      <View style={{ borderRadius: 12, overflow: "hidden" }}><Thumb uri={item.thumbUrl} size={68} radius={12} />{selecting ? <Mark on={selected} inset={5} /> : null}</View>
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Txt size={15} weight="600" lines={1}>{item.name}</Txt>
        <Txt size={12} tone={t.muted} lines={1}>{[item.designNo, item.categoryName].filter(Boolean).join(" · ")}</Txt>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}><Price item={item} /><StockPill item={item} /></View>
      </View>
      {selected ? <Ring radius={16} /> : null}
    </Pressable>
  );
}

/** Grey shapes of the same size as the cards while the first page loads. */
export function GridSkeleton({ grid }: { grid: boolean }) {
  const bone = { backgroundColor: t.primaryTint, borderRadius: 18 };
  return <View accessibilityLabel="Loading" style={{ paddingHorizontal: 16, flexDirection: "row", flexWrap: "wrap", gap: 12, overflow: "hidden", flex: 1 }}>{Array.from({ length: 6 }, (_, i) => <View key={i} style={[bone, grid ? { width: "48%", height: 250 } : { width: "100%", height: 88 }]} />)}</View>;
}
