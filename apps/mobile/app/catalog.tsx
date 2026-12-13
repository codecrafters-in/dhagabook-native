import { useState } from "react";
import type { CategoryRow, ProductPage } from "@dhagabook/shared";
import { api } from "../lib/client";
import { useDebounced, useLoad } from "../lib/hooks";
import { meters, rupees } from "../lib/format";
import { Async, Chips, Empty, Field, IconButton, Row, Screen, go } from "../lib/ui";

export default function Catalog() {
  const [cat, setCat] = useState("all");
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const cats = useLoad(() => api.get<CategoryRow[]>("/categories"));
  const list = useLoad(() => api.get<ProductPage>("/products", { q: dq, categoryId: cat === "all" || cat === "low" ? undefined : cat, stock: cat === "low" ? "low" : undefined, limit: 50 }), [cat, dq]);
  const fab = { label: "Add product", href: "/product/new" };
  return (
    <Screen tab="Stock" title="Items" fab={fab} right={<IconButton glyph="▣" label="Scan" onPress={() => go("/scan")} />}>
      <Field value={q} onChangeText={setQ} placeholder="Search name or code" />
      <Chips value={cat} onChange={setCat} items={[{ value: "all", label: "All" }, { value: "low", label: "Low stock" }, ...(cats.data ?? []).filter((c) => !c.parentId && !c.archived).map((c) => ({ value: c.id, label: c.name }))]} />
      <Async load={list}>{(p) => p.items.length === 0 ? <Empty title={dq || cat !== "all" ? "No items found" : "No products yet"} hint={dq || cat !== "all" ? "Try another search or filter." : "Add your first product."} action={dq || cat !== "all" ? undefined : fab} /> : (
        <>{p.items.map((i, n) => (
          <Row key={i.id} first={n === 0} href={`/product/${i.id}`} title={`${i.designNo} ${i.name}`.trim()} sub={`${rupees(i.priceWholesale || i.mrp)}${i.unitCode ? ` / ${i.unitCode}` : ""}`}
            right={meters(i.stock)} rightSub={i.lowCount > 0 || i.stock <= 0 ? (i.stock <= 0 ? "out of stock" : "low") : undefined} />
        ))}</>
      )}</Async>
    </Screen>
  );
}
