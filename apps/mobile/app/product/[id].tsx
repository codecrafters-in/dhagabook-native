import { useState } from "react";
import { Share, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import type { ProductDetail } from "@dhagabook/shared";
import { toArchive } from "../../lib/archive-words";
import { useAccess } from "../../lib/access";
import { api } from "../../lib/client";
import { startCart } from "../../lib/cart";
import { useLoad } from "../../lib/hooks";
import { meters, rupees } from "../../lib/format";
import { friendlyError } from "../../lib/errors";
import { ActionSheet, ConfirmSheet, InfoSheet } from "../../lib/sheets";
import { ColourPhotos, Movements, PhotoStrip, PriceLists, VariantsCard } from "../../lib/product-detail-parts";
import { EditCard, KV } from "../../lib/ui-items";
import { Actions, Async, Badge, Button, IconButton, Screen, Txt, go, t } from "../../lib/ui";

export default function Product() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const load = useLoad(() => api.get<ProductDetail>(`/products/${id}`), [id]);
  const [menu, setMenu] = useState(false), can = useAccess().can;
  const [remove, setRemove] = useState(false), [bad, setBad] = useState(""), counted = load.data?.trackStock !== false;
  const name = load.data ? `${load.data.designNo} ${load.data.name}`.trim() : "this item";
  const edit = (section: string) => `/product/edit?id=${id}&section=${section}`;
  return (
    <Screen title="Product" back="/catalog" refresh={load} right={<IconButton glyph="more" label="More" onPress={() => setMenu(true)} />}>
      <ActionSheet visible={menu} onClose={() => setMenu(false)} title={name} actions={[
        { label: "Edit all details", onPress: () => go(`/product/edit?id=${id}`) },
        { label: "Print labels", onPress: () => go(`/labels?products=${id}`) },
        { label: "Duplicate", onPress: () => go(`/product/new?copy=${id}`) },
        ...(counted ? [{ label: "Transfer stock", onPress: () => go(`/product/transfer?id=${id}`) }] : []),
        ...(load.data?.archived ? [{ label: "Restore", onPress: () => void api.post(`/archive/product/${id}/restore`, {}).then(load.reload, (x) => setBad(friendlyError(x))) }] : can("products", "delete") ? [{ label: "Delete", danger: true, onPress: () => setRemove(true) }] : []),
      ]} />
      <ConfirmSheet visible={remove} onClose={() => setRemove(false)} title={`Delete ${name}?`} message={toArchive("Old bills keep it.")} confirmLabel="Delete"
        onConfirm={async () => { await api.del(`/products/${id}`); router.replace("/catalog"); }} />
      <InfoSheet visible={!!bad} title="Not restored" message={bad} onClose={() => setBad("")} />
      <Async load={load}>{(p) => {
        const low = counted && p.stock <= p.alertBelow && p.alertBelow > 0;
        const unit = p.unitCode ?? p.unitName ?? "";
        return (
          <>
            <PhotoStrip p={p} onChange={load.reload} />
            <View style={{ gap: 4 }}>
              <Txt size={22} weight="700">{p.name}</Txt>
              <Txt size={13} tone={t.muted}>{[p.designNo, p.categoryName].filter(Boolean).join(" · ")}</Txt>
              <Txt size={22} weight="700" tone={t.primary}>{rupees(p.priceWholesale || p.mrp)}{unit ? ` / ${unit}` : ""}</Txt>
            </View>
            <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
              {p.archived ? <Badge tone="warn" label="In the Archive" /> : null}
              {low ? <Badge tone="warn" label="Low stock" /> : null}
              {p.isService ? <Badge label="Service" /> : !counted ? <Badge label="Stock not counted" /> : <Badge tone="good" label={`${meters(p.stock).replace(" m", unit ? ` ${unit}` : "")} in stock`} />}
            </View>
            <Actions>
              {counted ? <Button kind="ghost" label="Adjust stock" onPress={() => go(`/product/adjust?id=${p.id}`)} /> : null}
              <Button kind="ghost" label="Print labels" onPress={() => go(`/labels?products=${p.id}`)} />
            </Actions>
            <Button label="Add to bill" onPress={() => { startCart("invoice"); go(`/item-picker?q=${encodeURIComponent(p.designNo)}`); }} />

            <EditCard title="Basics" href={edit("basics")}>
              <KV k="Category" v={p.categoryName ?? ""} /><KV k="Unit" v={`${p.unitName ?? ""}${p.biggerUnitName ? ` · 1 ${p.biggerUnitName} = ${p.biggerUnitQty} ${unit}` : ""}`} />
              <KV k="HSN" v={p.hsn} /><KV k="GST" v={p.taxKind !== "taxable" ? p.taxKind.replace("_", " ") : p.taxRate != null ? `${p.taxRate}%${p.slabLimit ? `, ${p.slabPct}% above ${rupees(p.slabLimit)}` : ""}` : "None"} />
              {p.vendorName ? <KV k="Usual supplier" v={p.vendorName} /> : null}
              {p.description ? <Txt size={13} tone={t.muted}>{p.description}</Txt> : null}
            </EditCard>
            <EditCard title={`Prices${unit ? ` per ${unit}` : ""}`} href={edit("prices")}>
              <KV k="Sale price" v={rupees(p.priceWholesale)} /><KV k="Retail (MRP)" v={rupees(p.mrp)} /><KV k="Purchase cost" v={rupees(p.cost)} /><KV k="Lowest allowed" v={p.priceLowest ? rupees(p.priceLowest) : ""} />
            </EditCard>
            <PriceLists id={p.id} />
            <VariantsCard p={p} short={unit} onChange={load.reload} />
            <ColourPhotos p={p} onChange={load.reload} />
            {counted ? <EditCard title="Stock alerts" href={edit("stock")}>
              <KV k="Alert below" v={p.alertBelow ? `${p.alertBelow} ${unit}` : ""} /><KV k="Reorder to" v={p.reorderTo ? `${p.reorderTo} ${unit}` : ""} /><KV k="Where" v={p.godowns.join(", ")} />
            </EditCard> : null}
            <EditCard title="Extra details" href={edit("extra")}>
              {p.extra.length === 0 ? <Txt size={13} tone={t.muted}>None yet.</Txt> : p.extra.map((e) => <KV key={e.name} k={e.name} v={e.value} />)}
            </EditCard>
            {counted ? <Movements id={p.id} /> : null}
            <Button kind="ghost" label="Share" onPress={() => void Share.share({ message: `${p.designNo} ${p.name} ${rupees(p.priceWholesale || p.mrp)}` })} />
          </>
        );
      }}</Async>
    </Screen>
  );
}
