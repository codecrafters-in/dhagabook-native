import { useMemo, useState, type ReactNode } from "react";
import { Pressable, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import type { SalesItem } from "@dhagabook/shared";
import { useAccess } from "../lib/access";
import { api } from "../lib/client";
import { NewItemSheet } from "../lib/new-item";
import { addLine, removeLine, useCart } from "../lib/cart";
import { useDebounced, useLoad } from "../lib/hooks";
import { docCalc } from "../lib/sales-calc";
import { groupItems, type ItemGroup } from "../lib/sales-items";
import { inr, rupees } from "../lib/format";
import { Qty, Sheet } from "../lib/ui-sales";
import { Async, Button, Empty, Field, Ico, Screen, Txt, goBack, t } from "../lib/ui";

/** A row that is only tappable when it opens something (a row with its own buttons is a plain view, so buttons never nest). */
function Wrap({ press, style, children }: { press?: () => void; style: object; children: ReactNode }) {
  return press ? <Pressable accessibilityRole="button" onPress={press} style={style}>{children}</Pressable> : <View style={style}>{children}</View>;
}

/** Pick items for the bill. One-variant items take a quantity right on the row; items with colours or sizes open one sheet to set quantities for several variants at once. */
export default function ItemPicker() {
  const params = useLocalSearchParams<{ q?: string }>();
  const [q, setQ] = useState(params.q ?? "");
  const dq = useDebounced(q);
  const cart = useCart();
  const buying = cart.kind === "bill";
  const list = useLoad(() => api.get<SalesItem[]>("/sales/items", { q: dq, partyId: cart.party?.id, purchase: buying ? "1" : undefined }), [dq, buying, cart.party?.id]);
  const [open, setOpen] = useState<ItemGroup | null>(null), [making, setMaking] = useState(false), create = useAccess().can("products", "create");
  const inCart = (id: string) => cart.lines.find((l) => l.variantId === id)?.qty ?? 0;
  const setQty = (i: SalesItem, n: number) => (n > 0 ? addLine(i, n, cart.lines.find((l) => l.variantId === i.variantId)?.rate ?? i.rate) : removeLine(i.variantId));
  const groups = useMemo(() => groupItems(list.data ?? []), [list.data]);
  const count = cart.lines.filter((l) => l.qty > 0).length;
  const total = docCalc(cart.lines.filter((l) => l.qty > 0), { intra: true }).total;
  const fresh = open ? groups.find((g) => g.key === open.key) ?? open : null;

  const newItem = create ? <Button kind="ghost" icon="plus" label={q.trim() ? `New item "${q.trim()}"` : "New item"} onPress={() => setMaking(true)} /> : null;

  return (
    <Screen title={buying ? "Add items to purchase" : "Add items"} back="/quick-sale" bar={false}
      bottom={<View style={{ padding: 12, borderTopWidth: 1, borderTopColor: t.line, backgroundColor: t.surface }}><Button label={count ? `Done · ${count} item${count > 1 ? "s" : ""} · ${rupees(total)}` : "Done"} onPress={() => goBack("/quick-sale")} /></View>}>
      <Field value={q} onChangeText={setQ} placeholder="Search by name, design number or colour" returnKeyType="search" autoFocus />
      <Async load={list}>{() => groups.length === 0 ? <View style={{ gap: 12 }}><Empty title={q.trim() ? "No items found" : "No products yet"} hint={create ? "Add it here with its price. It goes on the bill and into your products." : "Try another word."} />{newItem}</View> : (
        <View style={{ gap: 8 }}>
          {newItem}
          {groups.map((g) => {
            const one = g.items.length === 1 ? g.items[0]! : null;
            const picked = g.items.reduce((a, i) => a + inCart(i.variantId), 0);
            return (
              <Wrap key={g.key} press={one ? undefined : () => setOpen(g)}
                style={{ minHeight: 64, borderRadius: 16, borderWidth: 1, borderColor: picked ? t.primary : t.line, backgroundColor: t.surface, padding: 12, flexDirection: "row", alignItems: "center", gap: 10 }}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Txt size={15} weight="700">{g.name}</Txt>
                  <Txt size={12} tone={t.muted}>{[g.designNo, one ? [one.colour, one.size].filter(Boolean).join(" ") : `${g.items.length} variants`].filter(Boolean).join(" · ")}</Txt>
                  <Txt size={12} tone={t.muted}>{g.maxRate ? rupees(g.minRate) : "No price yet"}{g.maxRate > g.minRate ? ` to ${rupees(g.maxRate)}` : ""}{!one || one.service ? "" : ` · Stock ${inr(one.stock)}`}</Txt>
                </View>
                {one ? (
                  picked > 0 ? <Qty compact value={picked} onChange={(n) => setQty(one, n)} />
                    : <Pressable accessibilityRole="button" accessibilityLabel={`Add ${g.name}`} onPress={() => setQty(one, 1)} style={{ minHeight: 44, minWidth: 72, borderRadius: 12, backgroundColor: t.primary, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 6, paddingHorizontal: 12 }}><Ico n="plus" size={16} color={t.primaryOnColor} /><Txt size={14} weight="700" tone={t.primaryOnColor}>Add</Txt></Pressable>
                ) : (
                  <View style={{ alignItems: "flex-end", gap: 2 }}>
                    {picked > 0 ? <Txt size={13} weight="700" tone={t.primary}>{inr(picked)} added</Txt> : <Txt size={13} weight="600" tone={t.primary}>Choose</Txt>}
                    <Ico n="next" size={16} color={t.muted} />
                  </View>
                )}
              </Wrap>
            );
          })}
        </View>
      )}</Async>
      <NewItemSheet visible={making} name={q} buying={buying} partyId={cart.party?.id} godownId={cart.godownId} onClose={() => setMaking(false)} onAdded={(i) => { addLine(i, 1, i.rate); setQ(""); list.reload(); }} />
      <Sheet visible={!!fresh} title={fresh?.name} onClose={() => setOpen(null)} footer={<Button label="Done" onPress={() => setOpen(null)} />}>
        {fresh?.designNo ? <Txt size={12} tone={t.muted}>{fresh.designNo} · set the quantity for each colour or size, then Done</Txt> : <Txt size={12} tone={t.muted}>Set the quantity for each colour or size, then Done</Txt>}
        {fresh?.items.map((i) => {
          const n = inCart(i.variantId);
          const over = !buying && !i.service && n > i.stock;
          return (
            <View key={i.variantId} style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 60, borderTopWidth: 1, borderTopColor: t.line, paddingTop: 8 }}>
              {i.hex ? <View style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: i.hex, borderWidth: 1, borderColor: t.line }} /> : null}
              <View style={{ flex: 1 }}>
                <Txt size={15} weight="600">{[i.colour, i.size].filter(Boolean).join(" · ") || i.name}</Txt>
                <Txt size={12} tone={over ? t.alert : t.muted}>{rupees(i.rate)}{i.service ? "" : ` · Stock ${inr(i.stock)}`}{over ? " (more than in stock)" : ""}</Txt>
              </View>
              <Qty compact value={n} onChange={(v) => setQty(i, v)} />
            </View>
          );
        })}
      </Sheet>
    </Screen>
  );
}
