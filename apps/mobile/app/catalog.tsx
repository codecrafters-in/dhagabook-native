import { useState } from "react";
import type { CategoryRow, ProductPage } from "@dhagabook/shared";
import { api } from "../lib/client";
import { useLoad } from "../lib/hooks";
import { meters, rupees } from "../lib/format";
import { Async, Chips, Empty, IconButton, Row, Screen, Txt, t } from "../lib/ui";

export default function Catalog() {
  const [cat, setCat] = useState("all");
  const [low, setLow] = useState(false);
  const cats = useLoad(() => api.get<CategoryRow[]>("/categories"));
  const list = useLoad(() => api.get<ProductPage>("/products", { categoryId: cat === "all" ? undefined : cat, stock: low ? "low" : undefined, limit: 50 }), [cat, low]);
  return (
    <Screen tab="Stock" title="Products" fab={{ label: "Add", href: "/scan" }} right={<IconButton glyph={low ? "▼" : "▽"} label="Filter low stock" onPress={() => setLow(!low)} />}>
      <Chips value={cat} onChange={setCat} items={[{ value: "all", label: "All" }, ...(cats.data ?? []).filter((c) => !c.parentId).map((c) => ({ value: c.id, label: c.name }))]} />
      {low ? <Txt size={13} tone={t.muted}>Showing low stock only</Txt> : null}
      <Async load={list}>{(p) => p.items.length === 0 ? <Empty title="No products" hint="Add products on the web app." /> : (
        <>{p.items.map((i, n) => (
          <Row key={i.id} first={n === 0} href={`/product/${i.id}`} title={`${i.designNo} ${i.name}`.trim()} sub={`${i.colourCount} colours · ${i.widthCount} widths`}
            right={rupees(i.priceWholesale || i.mrp)} rightSub={i.lowCount > 0 ? `${meters(i.stock)} · low` : meters(i.stock)} />
        ))}</>
      )}</Async>
    </Screen>
  );
}
