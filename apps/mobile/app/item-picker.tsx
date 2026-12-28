import { useMemo, useState } from "react";
import { View } from "react-native";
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
import { AddPill, AddQty, PickRow, VariantRows } from "../lib/pick-items";
import { Sheet } from "../lib/ui-sales";
import { Async, Button, Empty, Field, Screen, Txt, goBack, t } from "../lib/ui";

/** Pick items for the bill. Every product has the same Add button. With colours or sizes it opens them in a sheet, to add several at once. */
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
  const chosen = fresh ? fresh.items.reduce((n, i) => n + inCart(i.variantId), 0) : 0;

  const newItem = create ? <Button kind="ghost" icon="plus" label={q.trim() ? `New item "${q.trim()}"` : "New item"} onPress={() => setMaking(true)} /> : null;

  return (
    <Screen title={buying ? "Add items to purchase" : "Add items"} back="/quick-sale" bar={false}
      top={<Field value={q} onChangeText={setQ} placeholder="Search by name, design number or colour" returnKeyType="search" autoFocus />}
      bottom={<View style={{ padding: 12, borderTopWidth: 1, borderTopColor: t.line, backgroundColor: t.surface }}><Button label={count ? `Done · ${count} item${count > 1 ? "s" : ""} · ${rupees(total)}` : "Done"} onPress={() => goBack("/quick-sale")} /></View>}>
      <Async load={list}>{() => groups.length === 0 ? <View style={{ gap: 12 }}><Empty title={q.trim() ? "No items found" : "No products yet"} hint={create ? "Add it here with its price. It goes on the bill and into your products." : "Try another word."} />{newItem}</View> : (
        <View style={{ gap: 8 }}>
          {newItem}
          {groups.map((g) => {
            const one = g.items.length === 1 ? g.items[0]! : null;
            const picked = g.items.reduce((a, i) => a + inCart(i.variantId), 0);
            return <PickRow key={g.key} name={g.name} code={g.designNo} items={g.items} added={picked} right={one ? <AddQty name={g.name} value={picked} onChange={(n) => setQty(one, n)} /> : <AddPill name={g.name} added={picked} onPress={() => setOpen(g)} />} />;
          })}
        </View>
      )}</Async>
      <NewItemSheet visible={making} name={q} buying={buying} partyId={cart.party?.id} godownId={cart.godownId} onClose={() => setMaking(false)} onAdded={(i) => { addLine(i, 1, i.rate); setQ(""); list.reload(); }} />
      <Sheet visible={!!fresh} title={fresh?.name} onClose={() => setOpen(null)} footer={<Button label={chosen ? `Done · ${inr(chosen)} added` : "Done"} onPress={() => setOpen(null)} />}>
        <Txt size={13} tone={t.muted}>{[fresh?.designNo, "Add the colours and sizes you need"].filter(Boolean).join(" · ")}</Txt>
        {fresh ? <VariantRows items={fresh.items} qtyOf={inCart} onSet={setQty} buying={buying} /> : null}
      </Sheet>
    </Screen>
  );
}
