import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import type { CategoryRow, ProductListItem, ProductPage } from "@dhagabook/shared";
import { api } from "../lib/client";
import { useDebounced, useLoad } from "../lib/hooks";
import { rupees } from "../lib/format";
import { useSelection } from "../lib/selection";
import { friendlyError } from "../lib/errors";
import { ConfirmSheet } from "../lib/sheets";
import { CHIPS, noFilter, PRICES, productQuery, SORTS, type ProductFilter } from "../lib/product-logic";
import { GridCard, GridSkeleton, ListCard } from "../lib/product-cards";
import { Ico } from "../lib/icons";
import { BottomSheet, ChoiceSheet, MultiChips, SearchBar, ViewSwitch } from "../lib/ui-items";
import { ActionBar, Async, Button, Chips, Empty, Screen, Txt, go, t } from "../lib/ui";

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
  const list = useLoad(() => api.get<ProductPage>("/products", productQuery(q)), [key]);
  const [more, setMore] = useState<ProductListItem[]>([]);
  const [next, setNext] = useState<string | null>(null);
  useEffect(() => { setMore([]); setNext(list.data?.nextCursor ?? null); }, [list.data]);
  const pick = useSelection();
  const [archiving, setArchiving] = useState(false);
  const items = [...(list.data?.items ?? []), ...more];
  const add = { label: "Add product", href: "/product/new" };
  const live = (cats.data ?? []).filter((c) => !c.archived);
  const catName = (id: string) => (cats.data ?? []).find((c) => c.id === id)?.name ?? "";

  useEffect(() => { if (!list.loading) setPulled(false); }, [list.loading]);
  const now = useRef(key); now.current = key;
  const busy = useRef(false), rows = useRef<FlatList<ProductListItem | null>>(null);
  useEffect(() => { rows.current?.scrollToOffset({ offset: 0, animated: false }); }, [key]);
  async function loadMore() {
    if (!next || busy.current || list.loading) return;
    busy.current = true;
    // An answer for an older search or filter is dropped.
    try { const p = await api.get<ProductPage>("/products", productQuery(q, next)); if (now.current === key) { setMore((m) => [...m, ...p.items]); setNext(p.nextCursor); } } catch { /* scrolling again tries again */ } finally { busy.current = false; }
  }
  async function archive() {
    const ids = [...pick.sel];
    const fails: string[] = [];
    for (const id of ids) { try { await api.patch(`/products/${id}`, { archived: !f.drafts }); } catch (x) { fails.push(`${items.find((p) => p.id === id)?.name ?? "Item"}: ${friendlyError(x)}`); } }
    pick.clear(); list.reload();
    if (fails.length) throw new Error(`${ids.length - fails.length} of ${ids.length} done. ${fails.join(" ")}`);
  }
  const labels = () => go(`/labels?products=${[...pick.sel].join(",")}`);
  const set = (p: Partial<ProductFilter>) => { pick.clear(); setF((o) => ({ ...o, ...p })); };
  const chip = f.drafts ? "d" : f.stock, extra = [f.categoryId, f.price].filter(Boolean).length;
  const on = [f.categoryId ? { k: "categoryId" as const, label: catName(f.categoryId) || "Category" } : null, f.price ? { k: "price" as const, label: PRICES.find(([id]) => id === f.price)?.[1] ?? "" } : null].filter((x) => x !== null);
  const narrowed = !!(dq || extra || chip);
  const count = (p: ProductPage) => { const n = narrowed ? items.length : p.total; return `${n}${narrowed && next ? "+" : ""} product${n === 1 ? "" : "s"}`; };
  const grid = view === "grid";
  // An empty place at the end keeps a lone last card as wide as the others.
  const data: (ProductListItem | null)[] = grid && items.length % 2 ? [...items, null] : items;
  const one = (values: string[], cur: string) => values.find((v) => v !== cur) ?? "";
  const h = { fontSize: 13 } as const;

  return (
    <Screen tab="Stock" title="Products" scroll={false}
      right={(
        <Pressable accessibilityRole="button" accessibilityLabel="Add product" hitSlop={6} onPress={() => go(add.href)} style={{ flexDirection: "row", alignItems: "center", gap: 6, height: 38, paddingLeft: 10, paddingRight: 14, borderRadius: 12, backgroundColor: t.primary }}>
          <Ico n="plus" size={17} color={t.primaryOnColor} stroke={2.4} /><Txt size={14} weight="700" tone={t.primaryOnColor}>Add</Txt>
        </Pressable>
      )}
      select={{ count: pick.count, total: items.length, onClose: pick.clear, onAll: () => pick.all(items.map((i) => i.id)) }}
      bottom={pick.active ? <ActionBar><Button kind="ghost" label="Print labels" onPress={labels} /><Button kind="danger" label={f.drafts ? "Restore" : "Archive"} onPress={() => (f.drafts ? void archive().catch(() => undefined) : setArchiving(true))} /></ActionBar> : undefined}>
      <SearchBar value={f.q} onChange={(v) => setF({ ...f, q: v })} placeholder="Search products" onScan={() => go("/scan")} onFilters={() => setSheet(true)} active={extra} />
      <View style={{ marginHorizontal: -16 }}><Chips inset={16} value={chip} onChange={(v) => set({ drafts: v === "d", stock: v === "d" ? "" : v })} items={CHIPS.map(([value, label]) => ({ value: value as string, label }))} /></View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <Txt size={13} weight="600" tone={t.muted} lines={1} style={{ flex: 1 }}>{list.data ? count(list.data) : " "}</Txt>
        <Pressable accessibilityRole="button" accessibilityLabel="Sort" hitSlop={6} onPress={() => setSorting(true)} style={{ minHeight: 40, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 4 }}>
          <Ico n="sort" size={16} color={t.primary} /><Txt size={13} weight="700" tone={t.primary}>{SORTS.find(([id]) => id === f.sort)?.[1] ?? "Newest"}</Txt>
        </Pressable>
        <ViewSwitch value={view} onChange={setView} />
      </View>
      {on.length ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {on.map((x) => (
            <Pressable key={x.k} accessibilityRole="button" accessibilityLabel={`Remove filter ${x.label}`} hitSlop={6} onPress={() => set({ [x.k]: "" })} style={{ minHeight: 34, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, borderRadius: 999, backgroundColor: t.primaryTint }}>
              <Txt size={13} weight="600" tone={t.primary}>{x.label}</Txt><Ico n="close" size={13} color={t.primary} />
            </Pressable>
          ))}
        </View>
      ) : null}
      <View style={{ flex: 1, marginHorizontal: -16, marginBottom: -16 }}>
        {list.loading && !list.data ? <GridSkeleton grid={grid} /> : <Async load={list}>{() => (
          <FlatList ref={rows} key={view} data={data} numColumns={grid ? 2 : 1} keyExtractor={(i) => i?.id ?? "end"} {...(grid ? { columnWrapperStyle: { gap: 12 } } : {})}
            contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 20, gap: grid ? 12 : 10 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" showsVerticalScrollIndicator={false}
            refreshControl={<RefreshControl refreshing={pulled && list.loading} onRefresh={() => { setPulled(true); list.reload(); }} tintColor={t.primary} />}
            onEndReached={() => void loadMore()} onEndReachedThreshold={0.6} ListFooterComponent={next ? <ActivityIndicator color={t.primary} style={{ padding: 14 }} /> : undefined}
            ListEmptyComponent={<Empty title={narrowed ? "No products found" : "No products yet"} hint={dq || extra ? "Try another search or filter." : f.drafts ? "Archived products show here." : chip ? "Nothing here right now." : "Add your first product with its photo and price."} action={narrowed ? undefined : add} />}
            renderItem={({ item: i }) => {
              if (!i) return <View style={{ flex: 1 }} />;
              const p = { item: i, selecting: pick.active, selected: pick.has(i.id), onPress: () => (pick.active ? pick.toggle(i.id) : go(`/product/${i.id}`)), onLongPress: () => pick.toggle(i.id) };
              return grid ? <GridCard {...p} /> : <ListCard {...p} />;
            }} />
        )}</Async>}
      </View>
      <ChoiceSheet visible={sorting} title="Sort by" value={f.sort} options={SORTS.map(([value, label]) => ({ value, label }))} onPick={(v) => set({ sort: v })} onClose={() => setSorting(false)} />
      <BottomSheet visible={sheet} title="Filters" onClose={() => setSheet(false)} footer={<View style={{ flexDirection: "row", gap: 10, marginTop: 6 }}><View style={{ flex: 1 }}><Button kind="ghost" label="Clear" disabled={!extra} onPress={() => set({ categoryId: "", price: "" })} /></View><View style={{ flex: 1 }}><Button label="Show products" onPress={() => setSheet(false)} /></View></View>}>
        <Txt weight="700" style={h}>Price</Txt>
        <MultiChips items={PRICES.filter(([id]) => id).map(([value, label]) => ({ value, label }))} picked={f.price ? [f.price] : []} onChange={(v) => set({ price: one(v, f.price) })} />
        <Txt weight="700" style={{ ...h, marginTop: 6 }}>Category</Txt>
        {live.length ? <MultiChips items={live.map((c) => ({ value: c.id, label: c.parentId ? `${catName(c.parentId)} / ${c.name}` : c.name }))} picked={f.categoryId ? [f.categoryId] : []} onChange={(v) => set({ categoryId: one(v, f.categoryId) })} /> : <Txt size={13} tone={t.muted}>No categories yet. You can make one while adding a product.</Txt>}
      </BottomSheet>
      <ConfirmSheet visible={archiving} onClose={() => setArchiving(false)} title={`Archive ${pick.count} item${pick.count > 1 ? "s" : ""}?`}
        message="They move to Drafts: hidden from lists, bills and scanning. You can restore them." confirmLabel="Archive" onConfirm={archive} />
    </Screen>
  );
}
