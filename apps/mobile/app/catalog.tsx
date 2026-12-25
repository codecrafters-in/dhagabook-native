import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import type { CategoryRow, ProductListItem, ProductPage } from "@dhagabook/shared";
import { api } from "../lib/client";
import { useDebounced, useLoad } from "../lib/hooks";
import { meters, rupees } from "../lib/format";
import { useSelection } from "../lib/selection";
import { friendlyError } from "../lib/errors";
import { ConfirmSheet } from "../lib/sheets";
import { activeFilters, noFilter, PRICES, productQuery, SORTS, STOCKS, type ProductFilter } from "../lib/product-logic";
import { BottomSheet, Select, SearchBar, Seg, Thumb } from "../lib/ui-items";
import { ActionBar, Async, Button, Chips, Empty, IconButton, Row, Screen, Txt, go, t } from "../lib/ui";

let savedView: "grid" | "list" = "grid";

export default function Catalog() {
  const params = useLocalSearchParams<{ cat?: string }>();
  const [f, setF] = useState<ProductFilter>({ ...noFilter, stock: params.cat === "low" ? "low" : "" });
  const [view, setViewRaw] = useState<"grid" | "list">(savedView);
  const setView = (v: "grid" | "list") => { savedView = v; setViewRaw(v); };
  const [sheet, setSheet] = useState(false);
  const dq = useDebounced(f.q);
  const q = { ...f, q: dq };
  const key = JSON.stringify(q);
  const cats = useLoad(() => api.get<CategoryRow[]>("/categories"));
  const list = useLoad(() => api.get<ProductPage>("/products", productQuery(q)), [key]);
  const [more, setMore] = useState<ProductListItem[]>([]);
  const [next, setNext] = useState<string | null>(null);
  useEffect(() => { setMore([]); setNext(list.data?.nextCursor ?? null); }, [list.data]);
  const pick = useSelection();
  const [archiving, setArchiving] = useState(false);
  const items = [...(list.data?.items ?? []), ...more];
  const fab = { label: "Add product", href: "/product/new" };
  const catName = (id: string) => (cats.data ?? []).find((c) => c.id === id)?.name ?? "";

  async function loadMore() {
    if (!next) return;
    const p = await api.get<ProductPage>("/products", productQuery(q, next));
    setMore((m) => [...m, ...p.items]); setNext(p.nextCursor);
  }
  async function archive() {
    const ids = [...pick.sel];
    const fails: string[] = [];
    for (const id of ids) { try { await api.patch(`/products/${id}`, { archived: !f.drafts }); } catch (x) { fails.push(`${items.find((p) => p.id === id)?.name ?? "Item"}: ${friendlyError(x)}`); } }
    pick.clear(); list.reload();
    if (fails.length) throw new Error(`${ids.length - fails.length} of ${ids.length} done. ${fails.join(" ")}`);
  }
  const labels = () => go(`/labels?products=${[...pick.sel].join(",")}`);
  const badge = (i: ProductListItem) => (i.lowCount ? `Low: ${i.lowColour ?? ""}`.trim() : i.stock <= 0 ? "Out of stock" : undefined);
  const unit = (i: ProductListItem) => i.unitCode ?? "";
  const opts = (i: ProductListItem) => [i.colourCount ? `${i.colourCount} colour${i.colourCount > 1 ? "s" : ""}` : "", i.widthCount > 1 ? `${i.widthCount} widths` : ""].filter(Boolean).join(" · ");

  return (
    <Screen tab="Stock" title="Items" fab={fab} right={<IconButton glyph="scan" label="Scan" onPress={() => go("/scan")} />} refresh={list}
      select={{ count: pick.count, total: items.length, onClose: pick.clear, onAll: () => pick.all(items.map((i) => i.id)) }}
      bottom={pick.active ? <ActionBar><Button kind="ghost" label="Print labels" onPress={labels} /><Button kind="danger" label={f.drafts ? "Restore" : "Archive"} onPress={() => (f.drafts ? void archive().then(() => undefined) : setArchiving(true))} /></ActionBar> : undefined}>
      <SearchBar value={f.q} onChange={(v) => setF({ ...f, q: v })} placeholder="Search name, code or barcode" onFilters={() => setSheet(true)} active={activeFilters(f)} />
      <Chips value={f.drafts ? "d" : f.stock === "low" ? "low" : "p"} onChange={(v) => { pick.clear(); setF({ ...f, drafts: v === "d", stock: v === "low" ? "low" : f.stock === "low" ? "" : f.stock }); }} items={[{ value: "p", label: "All items" }, { value: "low", label: "Low stock" }, { value: "d", label: "Drafts" }]} />
      {f.categoryId || f.price || (f.stock && f.stock !== "low") || f.sort !== "newest" ? (
        <Pressable accessibilityRole="button" onPress={() => setF({ ...noFilter, q: f.q, drafts: f.drafts })} style={{ minHeight: 36, justifyContent: "center" }}>
          <Txt size={12} tone={t.muted}>{[f.categoryId ? catName(f.categoryId) : "", f.price ? PRICES.find(([id]) => id === f.price)?.[1] : "", f.stock && f.stock !== "low" ? STOCKS.find(([id]) => id === f.stock)?.[1] : "", f.sort !== "newest" ? `Sort: ${SORTS.find(([id]) => id === f.sort)?.[1]}` : ""].filter(Boolean).join(" · ")}  <Txt size={12} weight="700" tone={t.primary}>Clear filters</Txt></Txt>
        </Pressable>
      ) : null}
      <Async load={list}>{(p) => items.length === 0 ? <Empty title={dq || activeFilters(f) || f.drafts ? "No items found" : "No products yet"} hint={dq || activeFilters(f) ? "Try another search or filter." : f.drafts ? "Archived products show here." : "Add your first product."} action={dq || activeFilters(f) || f.drafts ? undefined : fab} /> : (
        <>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}><Txt size={12} tone={t.muted} style={{ flex: 1 }}>{p.total} designs{pick.active ? "" : ". Press and hold to select"}</Txt><Seg value={view} onChange={(v) => setView(v as "grid" | "list")} items={[{ value: "grid", label: "Grid" }, { value: "list", label: "List" }]} /></View>
          {view === "grid" ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 12 }}>
              {items.map((i) => (
                <Pressable key={i.id} accessibilityRole="button" accessibilityLabel={i.name} onPress={() => (pick.active ? pick.toggle(i.id) : go(`/product/${i.id}`))} onLongPress={() => pick.toggle(i.id)}
                  style={{ width: "48.5%", borderWidth: pick.has(i.id) ? 2 : 1, borderColor: pick.has(i.id) ? t.primary : t.line, borderRadius: 16, overflow: "hidden", backgroundColor: t.surface }}>
                  <Thumb uri={i.thumbUrl} fill radius={0} />
                  <View style={{ padding: 10, gap: 2 }}>
                    <Txt size={14} weight="600">{i.name}</Txt>
                    <Txt size={12} tone={t.muted}>{i.designNo}</Txt>
                    <Txt size={14} weight="700" tone={t.primary}>{rupees(i.priceWholesale || i.mrp)}{unit(i) ? ` / ${unit(i)}` : ""}</Txt>
                    <Txt size={12} tone={badge(i) ? t.alert : t.muted}>{badge(i) ?? `${meters(i.stock).replace(" m", unit(i) ? ` ${unit(i)}` : "")} in stock`}</Txt>
                  </View>
                </Pressable>
              ))}
            </View>
          ) : items.map((i, n) => (
            <Row key={i.id} first={n === 0} href={pick.active ? undefined : `/product/${i.id}`} onPress={pick.active ? () => pick.toggle(i.id) : undefined} onLongPress={() => pick.toggle(i.id)} selecting={pick.active} selected={pick.has(i.id)}
              lead={<Thumb uri={i.thumbUrl} size={48} />} title={i.name} sub={[i.designNo, i.categoryName, opts(i)].filter(Boolean).join(" · ")}
              right={meters(i.stock).replace(" m", unit(i) ? ` ${unit(i)}` : "")} rightSub={badge(i) ?? rupees(i.priceWholesale || i.mrp)} />
          ))}
          {next ? <Button kind="ghost" label="Load more" onPress={() => void loadMore()} /> : null}
        </>
      )}</Async>
      <BottomSheet visible={sheet} title="Filter and sort" onClose={() => setSheet(false)} footer={<View style={{ flexDirection: "row", gap: 8 }}><View style={{ flex: 1 }}><Button kind="ghost" label="Clear" onPress={() => setF({ ...noFilter, q: f.q, drafts: f.drafts })} /></View><View style={{ flex: 1 }}><Button label="Done" onPress={() => setSheet(false)} /></View></View>}>
        <Select label="Category" value={f.categoryId} onChange={(v) => setF({ ...f, categoryId: v })} options={[{ value: "", label: "All categories" }, ...(cats.data ?? []).filter((c) => !c.archived).map((c) => ({ value: c.id, label: c.parentId ? `${catName(c.parentId)} / ${c.name}` : c.name }))]} />
        <Select label="Stock level" value={f.stock} onChange={(v) => setF({ ...f, stock: v })} options={STOCKS.map(([value, label]) => ({ value, label }))} />
        <Select label="Price" value={f.price} onChange={(v) => setF({ ...f, price: v })} options={PRICES.map(([value, label]) => ({ value, label }))} />
        <Select label="Sort by" value={f.sort} onChange={(v) => setF({ ...f, sort: v })} options={SORTS.map(([value, label]) => ({ value, label }))} />
      </BottomSheet>
      <ConfirmSheet visible={archiving} onClose={() => setArchiving(false)} title={`Archive ${pick.count} item${pick.count > 1 ? "s" : ""}?`}
        message="They move to Drafts: hidden from lists, bills and scanning. You can restore them." confirmLabel="Archive" onConfirm={archive} />
    </Screen>
  );
}
