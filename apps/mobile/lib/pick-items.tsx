import type { ReactNode } from "react";
import { Pressable, View } from "react-native";
import type { SalesItem } from "@dhagabook/shared";
import { inr, rupees } from "./format";
import { byColour } from "./sales-items";
import { Qty } from "./ui-sales";
import { Ico, Txt, t } from "./ui";

/** The Add button of every product in a list. Once pieces of a product with colours or sizes are chosen it says how many. */
export function AddPill({ name, added = 0, open, onPress }: { name: string; added?: number; /** The colours and sizes under it are showing. */ open?: boolean; onPress: () => void }) {
  const tone = added ? t.primary : t.primaryOnColor;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={added ? `${name}: ${inr(added)} added, change` : `Add ${name}`} accessibilityState={open === undefined ? undefined : { expanded: open }} onPress={onPress}
      style={{ minHeight: 44, minWidth: 84, borderRadius: 12, borderWidth: 1, borderColor: t.primary, backgroundColor: added ? t.primaryTint : t.primary, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 6, paddingHorizontal: 12 }}>
      <Ico n={added ? "check" : "plus"} size={16} color={tone} stroke={2.4} /><Txt size={14} weight="700" tone={tone}>{added ? `${inr(added)} added` : "Add"}</Txt>
    </Pressable>
  );
}

/** Add, and after that the quantity in its place. */
export const AddQty = ({ name, value, onChange }: { name: string; value: number; onChange: (n: number) => void }) => (value > 0 ? <Qty compact value={value} onChange={onChange} /> : <AddPill name={name} onPress={() => onChange(1)} />);

/** One product of the list: name, code, price and stock on the left, Add on the right. `children` opens under it. */
export function PickRow({ name, code, items, added, right, children }: { name: string; code: string; items: SalesItem[]; added: number; right: ReactNode; children?: ReactNode }) {
  const one = items.length === 1 ? items[0]! : null, rates = items.map((i) => i.rate), low = Math.min(...rates), high = Math.max(...rates);
  const count = (of: (i: SalesItem) => string, one_: string, many: string) => { const n = new Set(items.map(of).filter(Boolean)).size; return n > 1 ? `${n} ${many}` : n === 1 ? `1 ${one_}` : ""; };
  const kinds = one ? [one.colour, one.size].filter(Boolean).join(" ") : [count((i) => i.colour, "colour", "colours"), count((i) => i.size, "size", "sizes")].filter(Boolean).join(", ");
  const stock = items.every((i) => i.service) ? "" : ` · Stock ${inr(items.reduce((a, i) => a + (i.service ? 0 : i.stock), 0))}`;
  return (
    <View style={{ borderRadius: 16, borderWidth: 1, borderColor: added ? t.primary : t.line, backgroundColor: t.surface, padding: 12, gap: 10 }}>
      <View style={{ minHeight: 44, flexDirection: "row", alignItems: "center", gap: 10 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Txt size={15} weight="700">{name || code}</Txt>
          <Txt size={12} tone={t.muted}>{[name ? code : "", kinds].filter(Boolean).join(" · ")}</Txt>
          <Txt size={12} tone={t.muted}>{high ? rupees(low) : "No price yet"}{high > low ? ` to ${rupees(high)}` : ""}{stock}</Txt>
        </View>
        {right}
      </View>
      {children}
    </View>
  );
}

/** The colours and sizes of one product, each with its own Add. With both, the sizes stand under their colour. */
export function VariantRows({ items, qtyOf, onSet, buying }: { items: SalesItem[]; qtyOf: (id: string) => number; onSet: (i: SalesItem, n: number) => void; buying?: boolean }) {
  const groups = byColour(items), split = groups.length > 1 && groups.some((g) => g.items.length > 1);
  const dot = (hex: string | null) => (hex ? <View style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: hex, borderWidth: 1, borderColor: t.line }} /> : null);
  return (
    <View>
      {groups.map((g) => (
        <View key={g.colour}>
          {split ? <View style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 36, paddingTop: 10, borderTopWidth: 1, borderTopColor: t.line }}>{dot(g.items[0]!.hex)}<Txt size={14} weight="700">{g.colour || "No colour"}</Txt></View> : null}
          {g.items.map((i, k) => {
            const n = qtyOf(i.variantId), over = !buying && !i.service && n > i.stock, label = (split ? i.size : [i.colour, i.size].filter(Boolean).join(" · ")) || i.sku || i.name;
            return (
              <View key={i.variantId} style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 60, paddingVertical: 8, paddingLeft: split ? 28 : 0, borderTopWidth: split && k === 0 ? 0 : 1, borderTopColor: t.line }}>
                {split ? null : dot(i.hex)}
                <View style={{ flex: 1 }}>
                  <Txt size={15} weight="600">{label}</Txt>
                  <Txt size={12} tone={over ? t.alert : t.muted}>{i.rate ? rupees(i.rate) : "No price yet"}{i.service ? "" : ` · Stock ${inr(i.stock)}`}{over ? " (more than in stock)" : ""}</Txt>
                </View>
                <AddQty name={[i.colour, i.size].filter(Boolean).join(" ") || i.name} value={n} onChange={(v) => onSet(i, v)} />
              </View>
            );
          })}
        </View>
      ))}
    </View>
  );
}
