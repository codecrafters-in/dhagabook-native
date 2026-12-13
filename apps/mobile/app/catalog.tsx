import { useState } from "react";
import { useLocalSearchParams } from "expo-router";
import type { CategoryRow, ProductPage } from "@dhagabook/shared";
import { api } from "../lib/client";
import { useDebounced, useLoad } from "../lib/hooks";
import { meters, rupees } from "../lib/format";
import { useSelection } from "../lib/selection";
import { friendlyError } from "../lib/errors";
import { ConfirmSheet } from "../lib/sheets";
import { ActionBar, Async, Button, Chips, Empty, Field, IconButton, Row, Screen, Txt, go, t } from "../lib/ui";

export default function Catalog() {
  const params = useLocalSearchParams<{ cat?: string }>();
  const [cat, setCat] = useState(params.cat === "low" ? "low" : "all");
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const cats = useLoad(() => api.get<CategoryRow[]>("/categories"));
  const list = useLoad(() => api.get<ProductPage>("/products", { q: dq, categoryId: cat === "all" || cat === "low" ? undefined : cat, stock: cat === "low" ? "low" : undefined, limit: 50 }), [cat, dq]);
  const pick = useSelection();
  const [archiving, setArchiving] = useState(false);
  const items = list.data?.items ?? [];
  const fab = { label: "Add product", href: "/product/new" };

  async function archive() {
    const ids = [...pick.sel];
    const fails: string[] = [];
    for (const id of ids) { try { await api.patch(`/products/${id}`, { archived: true }); } catch (x) { fails.push(`${items.find((p) => p.id === id)?.name ?? "Item"}: ${friendlyError(x)}`); } }
    pick.clear(); list.reload();
    if (fails.length) throw new Error(`${ids.length - fails.length} of ${ids.length} archived. ${fails.join(" ")}`);
  }
  const labels = () => go(`/labels?designs=${encodeURIComponent(items.filter((i) => pick.has(i.id)).map((i) => i.designNo).join(","))}`);

  return (
    <Screen tab="Stock" title="Items" fab={fab} right={<IconButton glyph="▣" label="Scan" onPress={() => go("/scan")} />} refresh={list}
      select={{ count: pick.count, total: items.length, onClose: pick.clear, onAll: () => pick.all(items.map((i) => i.id)) }}
      bottom={pick.active ? <ActionBar><Button kind="ghost" label="Print labels" onPress={labels} /><Button kind="danger" label="Archive" onPress={() => setArchiving(true)} /></ActionBar> : undefined}>
      <Field value={q} onChangeText={setQ} placeholder="Search name or code" returnKeyType="search" />
      <Chips value={cat} onChange={(v) => { setCat(v); pick.clear(); }} items={[{ value: "all", label: "All" }, { value: "low", label: "Low stock" }, ...(cats.data ?? []).filter((c) => !c.parentId && !c.archived).map((c) => ({ value: c.id, label: c.name }))]} />
      <Async load={list}>{(p) => p.items.length === 0 ? <Empty title={dq || cat !== "all" ? "No items found" : "No products yet"} hint={dq || cat !== "all" ? "Try another search or filter." : "Add your first product."} action={dq || cat !== "all" ? undefined : fab} /> : (
        <>
          {!pick.active ? <Txt size={12} tone={t.muted}>Tip: press and hold a row to select several.</Txt> : null}
          {p.items.map((i, n) => (
            <Row key={i.id} first={n === 0} href={pick.active ? undefined : `/product/${i.id}`} onPress={pick.active ? () => pick.toggle(i.id) : undefined} onLongPress={() => pick.toggle(i.id)} selecting={pick.active} selected={pick.has(i.id)}
              title={`${i.designNo} ${i.name}`.trim()} sub={`${rupees(i.priceWholesale || i.mrp)}${i.unitCode ? ` / ${i.unitCode}` : ""}`}
              right={meters(i.stock)} rightSub={i.lowCount > 0 || i.stock <= 0 ? (i.stock <= 0 ? "out of stock" : "low") : undefined} />
          ))}
        </>
      )}</Async>
      <ConfirmSheet visible={archiving} onClose={() => setArchiving(false)} title={`Archive ${pick.count} item${pick.count > 1 ? "s" : ""}?`}
        message="They are hidden from lists and bills. Stock history stays in your books." confirmLabel="Archive" onConfirm={archive} />
    </Screen>
  );
}
