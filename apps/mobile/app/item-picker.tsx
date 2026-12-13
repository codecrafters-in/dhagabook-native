import { useState } from "react";
import { useLocalSearchParams } from "expo-router";
import type { SalesItem } from "@dhagabook/shared";
import { api } from "../lib/client";
import { addLine, useCart } from "../lib/cart";
import { useDebounced, useLoad } from "../lib/hooks";
import { meters, rupees } from "../lib/format";
import { Async, Button, Card, Empty, Field, Row, Screen, goBack } from "../lib/ui";

export default function ItemPicker() {
  const params = useLocalSearchParams<{ q?: string }>();
  const [q, setQ] = useState(params.q ?? "");
  const dq = useDebounced(q);
  const [pick, setPick] = useState<SalesItem | null>(null);
  const [qty, setQty] = useState("");
  const [rate, setRate] = useState("");
  const cart = useCart();
  const list = useLoad(() => api.get<SalesItem[]>("/sales/items", { q: dq, purchase: cart.kind === "bill" ? "1" : undefined }), [dq, cart.kind]);

  const n = Number(qty), r = Number(rate);
  const valid = Number.isFinite(n) && n > 0 && Number.isFinite(r) && r >= 0 && rate !== "";
  return (
    <Screen title="Add item" back="/quick-sale">
      <Field value={q} onChangeText={setQ} placeholder="Search product" />
      {pick ? (
        <Card title={pick.label}>
          <Field label="Quantity" value={qty} onChangeText={setQty} keyboardType="decimal-pad" autoFocus />
          <Field label="Rate" value={rate} onChangeText={setRate} keyboardType="decimal-pad" />
          <Button kind="ghost" label="Cancel" onPress={() => setPick(null)} />
          <Button label="Add to bill" disabled={!valid} onPress={() => { addLine(pick, n, r); goBack("/quick-sale"); }} />
        </Card>
      ) : (
        <Async load={list}>{(items) => items.length === 0 ? <Empty title="No items found" hint="Add it as a product first." action={{ label: "Add product", href: "/product/new" }} /> : (
          <>{items.map((i, k) => <Row key={i.variantId} first={k === 0} title={i.label} sub={[i.colour, i.size].filter(Boolean).join(" · ")} right={rupees(i.rate)} rightSub={meters(i.stock)} onPress={() => { setPick(i); setRate(String(i.rate)); setQty(""); }} />)}</>
        )}</Async>
      )}
    </Screen>
  );
}
