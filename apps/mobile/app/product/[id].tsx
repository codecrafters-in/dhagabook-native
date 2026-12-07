import { Share, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import type { ProductDetail } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { useLoad } from "../../lib/hooks";
import { meters, rupees } from "../../lib/format";
import { Async, Badge, Button, Card, Row, Screen, Txt, go, t } from "../../lib/ui";

export default function Product() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const load = useLoad(() => api.get<ProductDetail>(`/products/${id}`), [id]);
  return (
    <Screen title="Product" back="/catalog">
      <Async load={load}>{(p) => (
        <>
          <View style={{ height: 160, borderRadius: 16, backgroundColor: t.chartBar, alignItems: "center", justifyContent: "center" }}>
            <Txt tone={t.muted}>{p.images.length} photos</Txt>
          </View>
          <View style={{ gap: 4 }}>
            <Txt size={22} weight="700">{p.designNo} {p.name}</Txt>
            <Txt size={22} weight="700" tone={t.primary}>{rupees(p.mrp)}{p.unitCode ? ` / ${p.unitCode}` : ""}</Txt>
            <Txt size={13} tone={t.muted}>Cost {rupees(p.cost)} · GST {p.taxRate ?? 0}%</Txt>
          </View>
          <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
            {p.stock <= p.alertBelow && p.alertBelow > 0 ? <Badge tone="warn" label="Low stock" /> : null}
            {p.categoryName ? <Badge label={p.categoryName} /> : null}
            {[...new Set(p.variants.map((v) => v.colour).filter((c): c is string => !!c))].map((c) => <Badge key={c} label={c} />)}
            {[...new Set(p.variants.map((v) => v.size))].map((z) => <Badge key={z} label={z} />)}
          </View>
          <Card title="Stock by place">
            <Row first title="Total on hand" right={meters(p.stock)} />
            {p.godowns.map((g) => <Row key={g} title={g} />)}
          </Card>
          <Button kind="ghost" label="Share" onPress={() => void Share.share({ message: `${p.designNo} ${p.name} ${rupees(p.mrp)}` })} />
          <Button label="Add to bill" onPress={() => go(`/item-picker?q=${encodeURIComponent(p.designNo)}`)} />
        </>
      )}</Async>
    </Screen>
  );
}
