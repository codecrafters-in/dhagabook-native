import { useEffect, useRef, useState } from "react";
import { FlatList, Pressable, RefreshControl, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import type { CategoryRow, ProductListItem, ProductPage } from "@dhagabook/shared";
import { ApiError } from "../lib/api";
import { api } from "../lib/client";
import { useDebounced, useLoad, usePages } from "../lib/hooks";
import { useSelection } from "../lib/selection";
import { friendlyError } from "../lib/errors";
import { ConfirmSheet, InfoSheet } from "../lib/sheets";
import { CHIPS, noFilter, PRICES, productQuery, SORTS, type ProductFilter } from "../lib/product-logic";
import { GridCard, GridSkeleton, ListCard } from "../lib/product-cards";
import { Ico } from "../lib/icons";
import { SharePhotosSheet } from "../lib/share-photos-sheet";
import { AddButton, FilterSheet, Pager, Tags, countOf } from "../lib/list";
import { PAGE } from "../lib/pages";
import { ChoiceSheet, Lines, SearchBar, Tiles, ViewSwitch } from "../lib/ui-items";
import { ActionBar, Async, Button, Chips, Empty, Screen, Txt, go, t } from "../lib/ui";

const NOUN = ["product", "products"] as const;
let savedView: "grid" | "list" = "grid";

export default function Catalog() {
  const params = useLocalSearchParams<{ cat?: string }>();
  const [f, setF] = useState<ProductFilter>({ ...noFilter, stock: params.cat === "low" ? "low" : "" });
  const [view, setViewRaw] = useState<"grid" | "list">(savedView);
  const setView = (v: "grid" | "list") => { savedView = v; setViewRaw(v); };
  const [sheet, setSheet] = useState(false), [sorting, setSorting] = useState(false), [pulled, setPulled] = useState(false);
  const dq = useDebounced(f.q);
  const q = { ...f, q: dq };
  const key = JSON.stringify(q);
  const cats = useLoad(() => api.get<CategoryRow[]>("/categories"));
  const list = usePages((page) => api.get<ProductPage>("/products", { ...productQuery(q), page, limit: PAGE }), [key]);
  const pick = useSelection();
  const [ask, setAsk] = useState<{ n: number; forGood: boolean } | null>(null), [info, setInfo] = useState(""), [sharing, setSharing] = useState(false);
  const items = list.data?.items ?? [];
  const add = { label: "Add product", href: "/product/new" };
  const live = (cats.data ?? []).filter((c) => !c.archived);
  const catName = (id: string) => (cats.data ?? []).find((c) => c.id === id)?.name ?? "";

  useEffect(() => { if (!list.loading) setPulled(false); }, [list.loading]);
  const rows = useRef<FlatList<ProductListItem | null>>(null);
  useEffect(() => { rows.current?.scrollToOffset({ offset: 0, animated: false }); }, [key, list.pages.page]);
  /** The same thing for every chosen product; those that could not be done are named. */
  async function each(what: (id: string) => Promise<unknown>) {
    const ids = [...pick.sel], fails: string[] = [];
    for (const id of ids) { try { await what(id); } catch (x) { fails.push(`${items.find((p) => p.id === id)?.name ?? "Product"}: ${x instanceof ApiError && x.status === 409 ? "used in a bill or has stock entries, so it stays in Drafts." : friendlyError(x)}`); } }
    pick.clear(); list.reload();
    if (fails.length) setInfo(`${ids.length - fails.length} of ${ids.length} done.\n\n${fails.join("\n")}`);
  }
  const toDrafts = () => each((id) => api.patch(`/products/${id}`, { archived: true }));
  const restore = () => void each((id) => api.patch(`/products/${id}`, { archived: false }));
  const forGood = () => each((id) => api.del(`/products/${id}`));
  const labels = () => go(`/labels?products=${[...pick.sel].join(",")}`);
  const set = (p: Partial<ProductFilter>) => { pick.clear(); setF((o) => ({ ...o, ...p })); };
  const chip = f.drafts ? "d" : f.stock, extra = [f.categoryId, f.price].filter(Boolean).length;
  const on = [f.categoryId ? { k: "categoryId" as const, label: catName(f.categoryId) || "Category" } : null, f.price ? { k: "price" as const, label: PRICES.find(([id]) => id === f.price)?.[1] ?? "" } : null].filter((x) => x !== null);
  const narrowed = !!(dq || extra || chip);
  const found = list.data?.found ?? 0, products = (n: number) => countOf(n, NOUN);
  const grid = view === "grid";
  // An empty place at the end keeps a lone last card as wide as the others.
  const data: (ProductListItem | null)[] = grid && items.length % 2 ? [...items, null] : items;
  const close = () => setAsk(null);
  // Categories with the ones under them; a sub-category whose parent is gone still shows.
  const tree = live.filter((c) => !c.parentId || !live.some((x) => x.id === c.parentId)).flatMap((c) => [{ value: c.id, label: c.name }, ...live.filter((x) => x.parentId === c.id).map((x) => ({ value: x.id, label: x.name, inset: true }))]);
  // The bars stay where they are while products are being chosen, only quiet, so nothing jumps under the finger.
  const quiet = { opacity: pick.active ? 0.35 : 1, pointerEvents: pick.active ? "none" : "auto" } as const;

  return (
    <Screen tab="Stock" title="Products" scroll={false}
      right={<AddButton {...add} />}
      select={{ count: pick.count, total: items.length, onClose: pick.clear, onAll: () => pick.all(items.map((i) => i.id)) }}
      bottom={pick.active ? (
        <ActionBar>
          {f.drafts ? <Button kind="ghost" icon="upload" label="Restore" onPress={restore} /> : <Button icon="share" label="Share" onPress={() => setSharing(true)} />}
          {f.drafts ? null : <Button kind="ghost" icon="barcode" label="Labels" onPress={labels} />}
          <Button kind="danger" icon="trash" label="Delete" onPress={() => setAsk({ n: pick.count, forGood: f.drafts })} />
        </ActionBar>
      ) : undefined}>
      <View style={[{ gap: 12 }, quiet]}>
      <SearchBar value={f.q} onChange={(v) => setF({ ...f, q: v })} placeholder="Search products" onScan={() => go("/scan")} onFilters={() => setSheet(true)} active={extra} />
      <View style={{ marginHorizontal: -16 }}><Chips inset={16} value={chip} onChange={(v) => set({ drafts: v === "d", stock: v === "d" ? "" : v })} items={CHIPS.map(([value, label]) => ({ value: value as string, label }))} /></View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <Txt size={13} weight="600" tone={t.muted} lines={1} style={{ flex: 1 }}>{list.data ? products(found) : " "}</Txt>
        <Pressable accessibilityRole="button" accessibilityLabel="Sort" hitSlop={6} onPress={() => setSorting(true)} style={{ minHeight: 40, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 4 }}>
          <Ico n="sort" size={16} color={t.primary} /><Txt size={13} weight="700" tone={t.primary}>{SORTS.find(([id]) => id === f.sort)?.[1] ?? "Newest"}</Txt>
        </Pressable>
        <ViewSwitch value={view} onChange={setView} />
      </View>
      {on.length ? <Tags items={on.map((x) => ({ label: x.label, clear: () => set({ [x.k]: "" }) }))} /> : null}
      </View>
      <View style={{ flex: 1, marginHorizontal: -16, marginBottom: -16, opacity: list.loading && list.data && !pulled ? 0.5 : 1 }}>
        {list.loading && !list.data ? <GridSkeleton grid={grid} /> : <Async load={list}>{() => (
          <FlatList ref={rows} key={view} data={data} numColumns={grid ? 2 : 1} keyExtractor={(i) => i?.id ?? "end"} {...(grid ? { columnWrapperStyle: { gap: 12 } } : {})}
            contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 20, gap: grid ? 12 : 10 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" showsVerticalScrollIndicator={false}
            refreshControl={<RefreshControl refreshing={pulled && list.loading} onRefresh={() => { setPulled(true); list.reload(); }} tintColor={t.primary} />}
            ListFooterComponent={pick.active || !found ? undefined : <Pager pages={list.pages} />}
            ListEmptyComponent={<Empty title={narrowed ? "No products found" : "No products yet"} hint={dq || extra ? "Try another search or filter." : f.drafts ? "Archived products show here." : chip ? "Nothing here right now." : "Add your first product with its photo and price."} action={narrowed ? undefined : add} />}
            renderItem={({ item: i }) => {
              if (!i) return <View style={{ flex: 1 }} />;
              const p = { item: i, selecting: pick.active, selected: pick.has(i.id), onPress: () => (pick.active ? pick.toggle(i.id) : go(`/product/${i.id}`)), onLongPress: () => pick.toggle(i.id) };
              return grid ? <GridCard {...p} /> : <ListCard {...p} />;
            }} />
        )}</Async>}
      </View>
      <ChoiceSheet visible={sorting} title="Sort by" value={f.sort} options={SORTS.map(([value, label]) => ({ value, label }))} onPick={(v) => set({ sort: v })} onClose={() => setSorting(false)} />
      <FilterSheet visible={sheet} onClose={() => setSheet(false)} active={extra} onClear={() => set({ categoryId: "", price: "" })} pages={list.pages} busy={list.loading || !list.data} noun={NOUN}>
        <Txt size={15} weight="700">Price</Txt>
        <Tiles items={PRICES.filter(([id]) => id).map(([value, label]) => ({ value, label }))} value={f.price} onChange={(v) => set({ price: v === f.price ? "" : v })} />
        <Txt size={15} weight="700" style={{ marginTop: 8 }}>Category</Txt>
        <Lines items={[{ value: "", label: "All categories" }, ...tree]} value={f.categoryId} onChange={(v) => set({ categoryId: v })} />
      </FilterSheet>
      <ConfirmSheet visible={!!ask} onClose={close} title={`Delete ${products(ask?.n ?? 0)}${ask?.forGood ? " for good" : ""}?`}
        message={ask?.forGood ? "They are removed with all their colours and sizes. This cannot be undone. A product used in a bill or with stock entries stays in Drafts." : "They move to Drafts: hidden from lists, bills and scanning. You can restore them from there."} confirmLabel={ask?.forGood ? "Delete for good" : "Delete"} onConfirm={ask?.forGood ? forGood : toDrafts} />
      {sharing ? <SharePhotosSheet items={items.filter((i) => pick.has(i.id))} onClose={() => setSharing(false)} onDone={() => { setSharing(false); pick.clear(); }} /> : null}
      <InfoSheet visible={!!info} title="Some products were not changed" message={info} onClose={() => setInfo("")} />
    </Screen>
  );
}
