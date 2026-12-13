import { Share, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import type { ProductDetail } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { startCart } from "../../lib/cart";
import { useLoad } from "../../lib/hooks";
import { meters, rupees } from "../../lib/format";
import { Actions, Async, Badge, Button, Card, Row, Screen, Txt, go, t } from "../../lib/ui";

export default function Product() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const load = useLoad(() => api.get<ProductDetail>(`/products/${id}`), [id]);
  return (
    <Screen title="Product" back="/catalog">
      <Async load={load}>{(p) => {
        const low = p.stock <= p.alertBelow && p.alertBelow > 0;
        return (
          <>
            <View style={{ gap: 4 }}>
              <Txt size={22} weight="700">{`${p.designNo} ${p.name}`.trim()}</Txt>
              <Txt size={22} weight="700" tone={t.primary}>{rupees(p.priceWholesale || p.mrp)}{p.unitCode ? ` / ${p.unitCode}` : ""}</Txt>
              <Txt size={13} tone={t.muted}>Cost {rupees(p.cost)} · GST {p.taxRate ?? 0}%</Txt>
            </View>
            <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
              {low ? <Badge tone="warn" label="Low stock" /> : null}
              {p.categoryName ? <Badge label={p.categoryName} /> : null}
            </View>
            <Card title="Stock">
              <Row first title="Total on hand" right={meters(p.stock)} rightSub={p.godowns.join(", ") || undefined} />
              {p.variants.filter((v) => !v.archived && p.variants.length > 1).map((v) => <Row key={v.id} title={[v.colour, v.size].filter(Boolean).join(" · ")} right={meters(v.stock)} />)}
            </Card>
            <Actions>
              <Button kind="ghost" label="Adjust stock" onPress={() => go(`/product/adjust?id=${p.id}`)} />
              <Button kind="ghost" label="Share" onPress={() => void Share.share({ message: `${p.designNo} ${p.name} ${rupees(p.priceWholesale || p.mrp)}` })} />
            </Actions>
            <Button label="Add to bill" onPress={() => { startCart("invoice"); go(`/item-picker?q=${encodeURIComponent(p.designNo)}`); }} />
          </>
        );
      }}</Async>
    </Screen>
  );
}
