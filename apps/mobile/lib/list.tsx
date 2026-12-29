import { ArchiveRows } from "./archive-list";
import { useContext, useEffect, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";
import { useSlice, type Loaded, type Pages } from "./hooks";
import { Ico, type IconName } from "./icons";
import { PAGE, pageSlots } from "./pages";
import { BottomSheet, ChoiceSheet, SearchBar } from "./ui-items";
import { ActionBar, Async, Button, Chips, Empty, IconButton, Screen, ScrollToView, Txt, go, t, type SelectState, type Tab } from "./ui";

/** Page numbers at the end of a list. Nothing at all when everything fits on one page, unless `always`. */
export function Pager({ pages: p, always, text }: { pages: Pages; always?: boolean; /** Under the numbers, instead of which rows these are. */ text?: string }) {
  const last = Math.ceil(p.found / p.size);
  if (last < 1 || (last === 1 && !always)) return null;
  const from = (p.page - 1) * p.size + 1;
  const box = { width: 42, height: 42, borderRadius: 13, alignItems: "center", justifyContent: "center" } as const;
  const arrow = (label: string, to: number, icon: "back" | "next") => {
    const on = to >= 1 && to <= last;
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={`${label} page`} accessibilityState={{ disabled: !on }} disabled={!on} onPress={() => p.go(to)} style={[box, { opacity: on ? 1 : 0.3 }]}>
        <Ico n={icon} size={20} color={t.primary} stroke={2.2} />
      </Pressable>
    );
  };
  return (
    <View style={{ alignItems: "center", gap: 6, paddingTop: 14, paddingBottom: 4 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4 }}>
        {arrow("Previous", p.page - 1, "back")}
        {pageSlots(p.page, last).map((n, i) => n === null ? <View key={`gap${i}`} style={[box, { width: 24 }]}><Txt size={14} weight="600" tone={t.muted}>…</Txt></View> : (
          <Pressable key={n} accessibilityRole="button" accessibilityLabel={`Page ${n}`} accessibilityState={{ selected: n === p.page }} onPress={() => p.go(n)}
            style={[box, n === p.page ? { backgroundColor: t.primary } : null]}>
            <Txt size={14} weight={n === p.page ? "700" : "600"} tone={n === p.page ? t.primaryOnColor : t.ink}>{n}</Txt>
          </Pressable>
        ))}
        {arrow("Next", p.page + 1, "next")}
      </View>
      <Txt size={12} tone={t.muted}>{text ?? `${from} to ${Math.min(p.found, from + p.size - 1)} of ${p.found}`}</Txt>
    </View>
  );
}

/** Pages of rows that are already loaded, on a screen that scrolls as a whole. Another page starts at its first row; a change in `by` (search, filter) starts at page 1. */
export function Paged<T>({ all, by, size = PAGE, children }: { all: T[]; by: unknown[]; size?: number; children: (rows: T[]) => ReactNode }) {
  const { rows, pages } = useSlice(all, by, size), top = useRef<ComponentRef<typeof View>>(null), toView = useContext(ScrollToView);
  return (
    <View ref={top} collapsable={false} style={{ gap: 12 }}>
      {children(rows)}
      <Pager pages={{ ...pages, go: (n) => { pages.go(n); toView(top.current); } }} />
    </View>
  );
}

/** The Add button at the right of a list's title. */
export function AddButton({ label, href, onPress, short }: { label: string; href?: string; /** Instead of `href`, when it opens a sheet on this page. */ onPress?: () => void; short?: { text: string; icon: IconName } }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} hitSlop={6} onPress={onPress ?? (() => href && go(href))} style={{ flexDirection: "row", alignItems: "center", gap: 6, height: 38, paddingLeft: 10, paddingRight: 14, borderRadius: 12, backgroundColor: t.primary }}>
      <Ico n={short?.icon ?? "plus"} size={17} color={t.primaryOnColor} stroke={2.4} /><Txt size={14} weight="700" tone={t.primaryOnColor}>{short?.text ?? "Add"}</Txt>
    </Pressable>
  );
}

/** Two to four views of one screen, side by side in one box. */
export function Segments<V extends string>({ items, value, onChange }: { items: { value: V; label: string; count?: number }[]; value: V; onChange: (v: V) => void }) {
  const counted = items.some((i) => i.count !== undefined);
  return (
    <View style={{ flexDirection: "row", padding: 4, borderRadius: 14, backgroundColor: t.primaryTint }}>
      {items.map((i) => {
        const on = i.value === value;
        return (
          <Pressable key={i.value} accessibilityRole="tab" accessibilityLabel={i.label} accessibilityState={{ selected: on }} onPress={() => onChange(i.value)}
            style={{ flex: 1, minHeight: counted ? 46 : 40, borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: on ? t.surface : "transparent" }}>
            <Txt size={items.length > 3 ? 12 : 13} weight="700" lines={1} tone={on ? t.primary : t.muted}>{i.label}</Txt>
            {counted ? <Txt size={11} weight="600" tone={t.muted}>{i.count ?? " "}</Txt> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

/** A few figures side by side in one card. */
export function Stats({ items }: { items: { label: string; value: string; note?: string; tone?: string }[] }) {
  return (
    <View style={{ flexDirection: "row", backgroundColor: t.surface, borderWidth: 1, borderColor: t.line, borderRadius: 16, paddingVertical: 12 }}>
      {items.map((i, n) => (
        <View key={i.label} style={{ flex: 1, gap: 2, paddingHorizontal: 14, borderLeftWidth: n ? 1 : 0, borderLeftColor: t.line }}>
          <Txt size={12} weight="600" tone={t.muted}>{i.label}</Txt>
          <Txt size={18} weight="700" tone={i.tone} lines={1}>{i.value}</Txt>
          {i.note ? <Txt size={12} tone={t.muted}>{i.note}</Txt> : null}
        </View>
      ))}
    </View>
  );
}

/** Filters in a sheet: Clear all at the top when something is chosen, and a button that says how many match. */
export function FilterSheet({ visible, onClose, active, onClear, pages, busy, noun, children }: { visible: boolean; onClose: () => void; active: number; onClear: () => void; pages: Pages; busy: boolean; noun: Noun; children: ReactNode }) {
  return (
    <BottomSheet visible={visible} title="Filters" onClose={onClose} action={active ? { label: "Clear all", onPress: onClear } : undefined}
      footer={<Button label={busy ? `Show ${noun[1]}` : pages.found ? `Show ${countOf(pages.found, noun)}` : `No ${noun[1]} match`} onPress={onClose} />}>{children}</BottomSheet>
  );
}

/** One and many: ["bill", "bills"]. */
export type Noun = readonly [string, string];
export const countOf = (n: number, noun: Noun) => `${n} ${noun[n === 1 ? 0 : 1]}`;

/**
 * Every list looks and works like this: views, search with filters, chips, then how many and the sort order. Those stay in place;
 * only the rows scroll, with the page numbers after the last row.
 */
export function ListScreen<C extends string, S extends string>({ title, tab, back, add, load, pages, noun, tabs, search, chips, sort, tags = [], summary, more, select, actions, archive, empty, children, sheets, numbered }: {
  title: string; tab?: Tab; back?: string; add?: { label: string; href?: string; /** Instead of `href`, when it opens a sheet on this page. */ onPress?: () => void; /** Other words than Add on the button. */ short?: { text: string; icon: IconName } }; load: Loaded<unknown>; pages: Pages; noun: Noun;
  tabs?: ReactNode; search?: { value: string; onChange: (v: string) => void; placeholder: string; onFilters?: () => void; active?: number };
  chips?: { value: C; onChange: (v: C) => void; items: { value: C; label: string }[] };
  sort?: { value: S; onChange: (v: S) => void; items: readonly (readonly [S, string])[] };
  /** Filters in force; a tap takes one away. */ tags?: { label: string; clear: () => void }[];
  /** Shown above the rows and scrolls with them. */ summary?: ReactNode; /** Opens more things to do, from a button beside Add. */ more?: () => void;
  /** The kinds in the Archive that belong to this list, such as "invoice,sales_draft": adds the "Archived" filter. */ archive?: string;
  select?: SelectState; /** Buttons for the chosen rows, side by side. */ actions?: ReactNode[];
  /** `none`: nothing was ever added. With a search or filter on, "nothing found" is said instead. */ empty: { narrowed: boolean; title: string; hint: string };
  children: ReactNode; /** Sheets and dialogs. */ sheets?: ReactNode; /** Show the page number also when there is only one page. */ numbered?: boolean;
}) {
  const [sorting, setSorting] = useState(false), [pulled, setPulled] = useState(false);
  const body = useRef<ComponentRef<typeof ScrollView>>(null);
  const [put, setPut] = useState(false), away = put && !!archive;
  // "Archived" is the last chip; a list without chips gets All and Archived.
  const own = chips?.items ?? [{ value: "all" as C, label: "All" }];
  const row = archive ? { value: (away ? ARCHIVED : chips?.value ?? "all") as C, items: [...own, { value: ARCHIVED as C, label: "Archived" }], onChange: (v: C) => { const on = (v as string) === ARCHIVED; setPut(on); if (!on) chips?.onChange(v); } } : chips;
  const picking = !!select && select.count > 0;
  useEffect(() => { if (!load.loading) setPulled(false); }, [load.loading]);
  useEffect(() => { body.current?.scrollTo({ y: 0, animated: false }); }, [pages.page, pages.key]);
  return (
    <Screen tab={tab} title={title} back={back} scroll={false} right={more ? <View style={{ flexDirection: "row", alignItems: "center" }}><IconButton glyph="more" label="More" onPress={more} />{add ? <AddButton {...add} /> : null}</View> : add ? <AddButton {...add} /> : undefined} select={select} bottom={picking && actions ? <ActionBar>{actions}</ActionBar> : undefined}>
      <View style={{ gap: 12, opacity: picking ? 0.35 : 1, pointerEvents: picking ? "none" : "auto" }}>
        {tabs}
        {search ? <SearchBar {...search} onFilters={away ? undefined : search.onFilters} /> : null}
        {row ? <View style={{ marginHorizontal: -16 }}><Chips inset={16} {...row} /></View> : null}
        {away ? null : <View style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: sort ? 32 : 20 }}>
          <Txt size={13} weight="600" tone={t.muted} lines={1} style={{ flex: 1 }}>{load.data ? countOf(pages.found, noun) : " "}</Txt>
          {sort ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Sort" hitSlop={8} onPress={() => setSorting(true)} style={{ minHeight: 32, flexDirection: "row", alignItems: "center", gap: 6, paddingLeft: 4 }}>
              <Ico n="sort" size={16} color={t.primary} /><Txt size={13} weight="700" tone={t.primary}>{sort.items.find(([id]) => id === sort.value)?.[1] ?? "Sort"}</Txt>
            </Pressable>
          ) : null}
        </View>}
        {!away && tags.length ? <Tags items={tags} /> : null}
      </View>
      <View style={{ flex: 1, marginHorizontal: -16, marginBottom: -16, opacity: load.loading && load.data && !pulled ? 0.5 : 1 }}>
        <ScrollView ref={body} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24, gap: 10 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={pulled && load.loading} onRefresh={() => { setPulled(true); load.reload(); }} tintColor={t.primary} />}>
          {picking || away ? null : summary}
          {away ? <ArchiveRows kinds={archive} q={search?.value ?? ""} onChange={load.reload} /> : <Async load={load}>{() => pages.found === 0
            ? <Empty title={empty.narrowed ? `No ${noun[1]} found` : empty.title} hint={empty.narrowed ? "Try another search or filter." : empty.hint} action={empty.narrowed || !add?.href ? undefined : { label: add.label, href: add.href }} />
            : <>{children}{picking ? null : <Pager pages={pages} always={numbered} />}</>}</Async>}
        </ScrollView>
      </View>
      {sort ? <ChoiceSheet visible={sorting} title="Sort by" value={sort.value} options={sort.items.map(([value, label]) => ({ value, label }))} onPick={(v) => sort.onChange(v as S)} onClose={() => setSorting(false)} /> : null}
      {sheets}
    </Screen>
  );
}

/** The value of the "Archived" chip. */
export const ARCHIVED = "__archived";

/** The filters in force, each with a cross. */
export function Tags({ items }: { items: { label: string; clear: () => void }[] }) {
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      {items.map((x) => (
        <Pressable key={x.label} accessibilityRole="button" accessibilityLabel={`Remove filter ${x.label}`} hitSlop={6} onPress={x.clear} style={{ minHeight: 34, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, borderRadius: 999, backgroundColor: t.primaryTint }}>
          <Txt size={13} weight="600" tone={t.primary}>{x.label}</Txt><Ico n="close" size={13} color={t.primary} />
        </Pressable>
      ))}
    </View>
  );
}
