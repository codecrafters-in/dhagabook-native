import { Children, createContext, useCallback, useContext, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View, type TextInputProps } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, usePathname, type Href } from "expo-router";
import { Ico, ICONS, type IconName } from "./icons";
import { TabBar } from "./nav-bar";
import { setDrawer } from "./drawer-state";
import { tabFor, type TabId } from "./nav-menu";
import { color, radius } from "@dhagabook/ui";
import { ApiError } from "./api";
import type { Loaded } from "./hooks";
import { Lift, useFieldInView, useKeyboardUp } from "./keyboard";

/** Tiny design system: tokens come from @dhagabook/ui, sizes from the mobile design (390px canvas). */
export const t = {
  ...color,
  ink: color.text,
  muted: color.textMuted,
  line: color.border,
};
const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: t.bg },
  body: { padding: 16, paddingTop: 4, gap: 12 },
  bone: { backgroundColor: t.chartBar, borderRadius: 8 },
  header: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, paddingVertical: 8 },
  title: { flex: 1, fontSize: 22, fontWeight: "700", color: t.ink },
  icon: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: radius.lg },
  card: { backgroundColor: t.surface, borderWidth: 1, borderColor: t.line, borderRadius: radius.xl, padding: 14, gap: 10 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 60, paddingVertical: 8, borderTopWidth: 1, borderTopColor: t.line },
  /** A row that is not inside a card is a small card of its own, so no list sits bare on the background. */
  rowCard: { backgroundColor: t.surface, borderWidth: 1, borderTopWidth: 1, borderColor: t.line, borderRadius: radius.lg, paddingHorizontal: 14, paddingVertical: 10 },
  chip: { paddingHorizontal: 14, minHeight: 40, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", borderWidth: 1 },
  btn: { minHeight: 48, borderRadius: radius.lg, alignItems: "center", justifyContent: "center", paddingHorizontal: 18, flexDirection: "row", gap: 8 },
  input: { minHeight: 48, borderRadius: radius.lg, borderWidth: 1, borderColor: t.line, backgroundColor: t.surface, paddingHorizontal: 14, fontSize: 15, color: t.ink },
  nav: { flexDirection: "row", backgroundColor: t.surface, borderTopWidth: 1, borderTopColor: t.line, paddingTop: 6, paddingBottom: 10, paddingHorizontal: 4 },
  navItem: { flex: 1, alignItems: "center", gap: 3, minHeight: 52, justifyContent: "center" },
  fab: { position: "absolute", right: 16, bottom: 84, minHeight: 52, borderRadius: radius.xl, backgroundColor: t.primary, paddingHorizontal: 20, justifyContent: "center" },
});

/** True for anything drawn inside a Card. */
export const InCard = createContext(false);
/** Scrolls the screen so that this view is at the top. */
export const ScrollToView = createContext<(v: ComponentRef<typeof View> | null) => void>(() => undefined);
export const useBareRow = () => (useContext(InCard) ? null : s.rowCard);
/** In a card a row is slimmer: the card itself already gives it room. */
const CARD_ROW = { minHeight: 48, paddingTop: 10, paddingBottom: 6 }, CARD_ROW_FIRST = { minHeight: 48, paddingTop: 2, paddingBottom: 6, borderTopWidth: 0 };
/** Two or three buttons side by side: smaller words, so none breaks in the middle. */
const Tight = createContext(false);

export const go = (href: string) => router.push(href as Href);
export const goBack = (fallback: string) => (router.canGoBack() ? router.back() : router.replace(fallback as Href));

export function Txt({ children, size = 14, weight = "400", tone = t.ink, style, lines }: { children: ReactNode; /** Cut with "…" after this many lines. */ lines?: number; size?: number; weight?: "400" | "500" | "600" | "700"; tone?: string; style?: object }) {
  return <Text numberOfLines={lines} style={[{ fontSize: size, fontWeight: weight, color: tone }, style]}>{children}</Text>;
}

export type Tab = "Home" | "Sell" | "Stock" | "Parties" | "More";
const TAB_ID: Record<Tab, TabId> = { Home: "home", Sell: "sell", Stock: "stock", Parties: "parties", More: "more" };

export interface SelectState { count: number; total: number; onClose: () => void; onAll: () => void }

export function Screen({ children, tab, bar = true, fab, scroll = true, title, back, right, top, bottom, refresh, select }: {
  children: ReactNode; tab?: Tab; fab?: { label: string; href: string }; scroll?: boolean;
  title?: string; back?: string; right?: ReactNode; bottom?: ReactNode; /** Stays in place under the title while the rest scrolls: the search box and its chips. */ top?: ReactNode;
  /** The bottom bar shows on every screen on its own; pass `bar={false}` to hide it (full-screen pickers). `tab` forces which tab is lit. */ bar?: boolean;
  /** Pull down to reload this data. */ refresh?: Loaded<unknown>;
  /** Set while rows are being selected: replaces the header and hides the tab bar and the add button. */ select?: SelectState;
}) {
  const picking = !!select && select.count > 0;
  const { body, inner, scroll: scroller, content } = useFieldInView(), typing = useKeyboardUp();
  const toView = useCallback((v: ComponentRef<typeof View> | null) => { if (v && inner.current) v.measureLayout(inner.current, (_x, y) => body.current?.scrollTo({ y: Math.max(0, y - 12), animated: false })); }, [body, inner]);
  return (
    <SafeAreaView style={s.screen} edges={["top", "bottom"]}><Lift>
      {picking ? <SelectHeader {...select} /> : title ? <Header title={title} back={back} right={right} /> : null}
      {top && !picking ? <View style={{ paddingHorizontal: 16, paddingTop: 4, paddingBottom: 10, gap: 10 }}>{top}</View> : null}
      {scroll ? (
        <ScrollView {...scroller} keyboardDismissMode={top ? "on-drag" : "none"} keyboardShouldPersistTaps="handled"
          refreshControl={refresh ? <RefreshControl refreshing={refresh.loading && refresh.data !== null} onRefresh={refresh.reload} tintColor={t.primary} /> : undefined}><View {...content} style={[s.body, fab && !picking ? { paddingBottom: 96 } : null]}><ScrollToView.Provider value={toView}>{children}</ScrollToView.Provider></View></ScrollView>
      ) : <View style={[s.body, { flex: 1 }]}>{children}</View>}
      {fab && !picking && !typing ? <Pressable accessibilityRole="button" style={s.fab} onPress={() => go(fab.href)}><Text style={{ color: t.primaryOnColor, fontWeight: "700", fontSize: 15 }}>+ {fab.label}</Text></Pressable> : null}
      {bottom}
      {bar && !picking && !typing ? <TabBar tab={tab ? TAB_ID[tab] : undefined} /> : null}
    </Lift></SafeAreaView>
  );
}

function SelectHeader({ count, total, onClose, onAll }: SelectState) {
  return (
    <View style={[s.header, { paddingLeft: 6, gap: 2 }]}>
      <Pressable accessibilityRole="button" accessibilityLabel="Clear selection" style={s.icon} onPress={onClose}><Ico n="close" size={22} color={t.ink} /></Pressable>
      <Text style={[s.title, { fontSize: 20, paddingLeft: 4 }]} numberOfLines={1}>{count} selected</Text>
      <Pressable accessibilityRole="button" hitSlop={6} style={{ height: 38, justifyContent: "center", paddingHorizontal: 14, borderRadius: 12, backgroundColor: t.primaryTint }} onPress={onAll}><Txt size={14} weight="700" tone={t.primary}>{count >= total ? "Select none" : "Select all"}</Txt></Pressable>
    </View>
  );
}

/** Bottom bar with the actions for the selected rows (sits above the keyboard-free bottom edge). */
export function ActionBar({ children }: { children: ReactNode }) {
  const all = Children.toArray(children), two = all.length > 3; // four or more do not fit side by side on a phone
  return <View style={{ flexDirection: "row", flexWrap: two ? "wrap" : "nowrap", gap: 10, padding: 12, borderTopWidth: 1, borderTopColor: t.line, backgroundColor: t.surface }}>{all.map((c, i) => <View key={i} style={two ? { flexGrow: 1, flexBasis: "40%" } : { flex: 1 }}>{c}</View>)}</View>;
}

/** A small framed button; the area that takes the tap stays 44. */
export const MenuButton = () => (
  <Pressable accessibilityRole="button" accessibilityLabel="Menu" style={s.icon} onPress={() => setDrawer(true)}>
    <View style={{ width: 34, height: 34, borderRadius: 11, borderWidth: 1, borderColor: t.line, backgroundColor: t.surface, alignItems: "center", justifyContent: "center" }}><Ico n="menu" size={17} color={t.ink} /></View>
  </Pressable>
);

/** The menu is always on the upper left; a page inside another one has the back arrow before it. */
function Header({ title, back, right }: { title: string; back?: string; right?: ReactNode }) {
  const menu = tabFor(usePathname()) !== null;
  return (
    <View style={[s.header, back || menu ? { paddingLeft: 6, gap: 2 } : null]}>
      {back ? <Pressable accessibilityLabel="Back" style={[s.icon, menu ? { width: 40 } : null]} onPress={() => goBack(back)}><Ico n="back" size={24} color={t.ink} /></Pressable> : null}
      {menu ? <MenuButton /> : null}
      <Text style={[s.title, { fontSize: 20, paddingLeft: 4 }]} numberOfLines={1}>{title}</Text>
      {right}
    </View>
  );
}

/** Round 44px icon button. `glyph` may be an icon name (preferred: "more", "print", "share"...) or a short text. */
export const IconButton = ({ glyph, label, onPress }: { glyph: string; label: string; onPress: () => void }) => (
  <Pressable accessibilityLabel={label} style={s.icon} onPress={onPress}>{glyph in ICONS ? <Ico n={glyph as IconName} size={20} color={t.ink} /> : <Text style={{ fontSize: 18, color: t.ink }}>{glyph}</Text>}</Pressable>
);
export { Ico };

export const Card = ({ children, title, sub, action }: { children?: ReactNode; title?: string; /** One line under the title. */ sub?: string; action?: { label: string; href: string } }) => (
  <View style={s.card}>
    {title ? <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}><Txt size={16} weight="700">{title}</Txt>{action ? <Pressable onPress={() => go(action.href)}><Txt size={13} weight="600" tone={t.primary}>{action.label}</Txt></Pressable> : null}</View> : null}
    {sub ? <Txt size={13} tone={t.muted} style={{ marginTop: -6 }}>{sub}</Txt> : null}
    <InCard.Provider value={true}>{children}</InCard.Provider>
  </View>
);

export function Row({ title, sub, right, rightSub, href, onPress, lead, first, next, onLongPress, selecting, selected, short }: {
  title: string; sub?: string; right?: ReactNode; rightSub?: string; href?: string; onPress?: () => void; lead?: ReactNode; first?: boolean; /** Show the arrow also when it opens with `onPress`. */ next?: boolean;
  /** Long press to start selecting; while `selecting`, a tap calls onPress to toggle and a checkbox shows. */ onLongPress?: () => void; selecting?: boolean; selected?: boolean; /** For long lists: the name takes two lines at most and the line under it one, so rows stay level. */ short?: boolean;
}) {
  const bare = useBareRow();
  const press = onPress ?? (href ? () => go(href) : undefined);
  return (
    <Pressable disabled={!press} onPress={press} onLongPress={onLongPress} delayLongPress={350} accessibilityState={selecting ? { selected: !!selected } : undefined}
      style={[s.row, bare ?? (first ? CARD_ROW_FIRST : CARD_ROW), selected ? { backgroundColor: t.primaryTint } : null]}>
      {selecting ? <View style={{ width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: selected ? t.primary : t.muted, backgroundColor: selected ? t.primary : "transparent", alignItems: "center", justifyContent: "center" }}>{selected ? <Ico n="check" size={15} color={t.primaryOnColor} stroke={2.4} /> : null}</View> : null}
      {lead}
      <View style={{ flex: 1, gap: 2 }}>
        <Txt size={15} weight="600" lines={short ? 2 : undefined}>{title}</Txt>
        {sub ? <Txt size={13} tone={t.muted} lines={short ? 1 : undefined}>{sub}</Txt> : null}
      </View>
      <View style={{ alignItems: "flex-end", gap: 4 }}>
        {typeof right === "string" ? <Txt size={14} weight="600">{right}</Txt> : right}
        {rightSub ? <Txt size={12} tone={t.muted}>{rightSub}</Txt> : null}
      </View>
      {(next || (href && right === undefined)) && !selecting ? <Ico n="next" size={18} color={t.muted} /> : null}
    </Pressable>
  );
}

export const Badge = ({ label, tone = "muted" }: { label: string; tone?: "muted" | "good" | "warn" | "bad" }) => (
  <View style={{ alignSelf: "flex-end", paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.pill, backgroundColor: tone === "good" ? t.receive.bg : tone === "warn" ? t.pay.bg : tone === "bad" ? "#FDECEC" : t.primaryTint }}>
    <Text style={{ fontSize: 12, fontWeight: "600", color: tone === "good" ? t.receive.text : tone === "warn" ? t.pay.text : tone === "bad" ? t.alert : t.muted }}>{label}</Text>
  </View>
);

export function Chips<V extends string>({ items, value, onChange, inset = 0 }: { items: { value: V; label: string }[]; value: V; onChange: (v: V) => void; /** Space at both ends when the row runs to the screen edge. */ inset?: number }) {
  // A screen can open with a chip that is off to the right: bring that one into view, until the row is touched.
  const row = useRef<ComponentRef<typeof ScrollView>>(null), touched = useRef(false);
  return (
    <ScrollView ref={row} onTouchStart={() => { touched.current = true; }} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: inset }} style={{ flexGrow: 0, flexShrink: 0 }}>
      {items.map((i) => (
        <Pressable key={i.value} accessibilityRole="button" accessibilityState={{ selected: i.value === value }} onPress={() => onChange(i.value)}
          onLayout={(e) => { if (i.value !== value || touched.current) return; const { x, width } = e.nativeEvent.layout; if (x + width > 300) setTimeout(() => row.current?.scrollTo({ x: x - 80, animated: false }), 0); }}
          style={[s.chip, i.value === value ? { backgroundColor: t.primary, borderColor: t.primary } : { backgroundColor: t.surface, borderColor: t.line }]}>
          <Text style={{ fontSize: 13, fontWeight: "600", color: i.value === value ? t.primaryOnColor : t.ink }}>{i.label}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

export function Button({ label, onPress, kind = "primary", busy, disabled, icon }: { icon?: IconName; label: string; onPress: () => void; kind?: "primary" | "ghost" | "danger"; busy?: boolean; disabled?: boolean }) {
  const primary = kind === "primary";
  const danger = kind === "danger", tight = useContext(Tight);
  return (
    <Pressable accessibilityRole="button" disabled={disabled || busy} onPress={onPress}
      style={[s.btn, tight ? { paddingHorizontal: 6 } : null, primary ? { backgroundColor: t.primary } : danger ? { backgroundColor: t.surface, borderWidth: 1, borderColor: t.alert } : { backgroundColor: t.surface, borderWidth: 1, borderColor: t.line }, disabled ? { opacity: 0.5 } : null]}>
      {busy ? <ActivityIndicator color={primary ? t.primaryOnColor : t.primary} /> : icon ? <Ico n={icon} size={18} color={primary ? t.primaryOnColor : danger ? t.alert : t.primary} /> : null}
      <Text style={{ fontSize: tight ? 14 : 15, fontWeight: "700", textAlign: "center", flexShrink: 1, color: primary ? t.primaryOnColor : danger ? t.alert : t.primary }}>{label}</Text>
    </Pressable>
  );
}

export function Field({ label, ...props }: { label?: string } & TextInputProps) {
  return (
    <View style={{ gap: 6 }}>
      {label ? <Txt size={13} weight="600" tone={t.muted}>{label}</Txt> : null}
      <TextInput accessibilityLabel={label} placeholderTextColor={t.muted} autoCapitalize="none" {...props} style={[s.input, props.style]} />
    </View>
  );
}

/** Password box with a Show / Hide toggle. */
export function PasswordField({ label = "Password", ...props }: { label?: string } & TextInputProps) {
  const [show, setShow] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <Txt size={13} weight="600" tone={t.muted}>{label}</Txt>
      <View>
        <TextInput accessibilityLabel={label} placeholderTextColor={t.muted} autoCapitalize="none" autoCorrect={false} {...props} secureTextEntry={!show} style={[s.input, { paddingRight: 70 }, props.style]} />
        <Pressable accessibilityRole="button" accessibilityLabel={show ? "Hide password" : "Show password"} onPress={() => setShow(!show)} style={{ position: "absolute", right: 0, top: 0, bottom: 0, width: 66, alignItems: "center", justifyContent: "center" }}>
          <Txt size={13} weight="700" tone={t.primary}>{show ? "Hide" : "Show"}</Txt>
        </Pressable>
      </View>
    </View>
  );
}

export const Empty = ({ title, hint, action }: { title: string; hint?: string; action?: { label: string; href: string } }) => (
  <View style={{ alignItems: "center", gap: 6, padding: 32 }}>
    <Txt size={16} weight="700">{title}</Txt>
    {hint ? <Txt size={13} tone={t.muted} style={{ textAlign: "center" }}>{hint}</Txt> : null}
    {action ? <View style={{ alignSelf: "stretch", marginTop: 10 }}><Button label={action.label} onPress={() => go(action.href)} /></View> : null}
  </View>
);

/** Grey placeholder rows shown while a list loads. */
export const Skeleton = ({ rows = 4 }: { rows?: number }) => (
  <View accessibilityLabel="Loading" style={{ gap: 14, paddingVertical: 8 }}>
    {Array.from({ length: rows }, (_, i) => (
      <View key={i} style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <View style={[s.bone, { width: 40, height: 40, borderRadius: 20 }]} />
        <View style={{ flex: 1, gap: 8 }}><View style={[s.bone, { height: 12, width: "60%" }]} /><View style={[s.bone, { height: 10, width: "35%" }]} /></View>
        <View style={[s.bone, { height: 12, width: 56 }]} />
      </View>
    ))}
  </View>
);

export const Note = ({ children, bad }: { children: ReactNode; bad?: boolean }) => <Txt size={13} tone={bad ? t.alert : t.muted}>{children}</Txt>;

/** Spinner, error (with sign-in-again on 401) or the loaded content. */
export function Async<T>({ load, children }: { load: Loaded<T>; children: (data: NonNullable<T>) => ReactNode }) {
  if (load.loading && !load.data) return <Skeleton />;
  if (load.error) {
    const expired = load.error instanceof ApiError && load.error.status === 401;
    return (
      <View style={{ gap: 12, padding: 16 }}>
        <Empty title="Could not load" hint={load.error.message} />
        <Button label={expired ? "Sign in again" : "Try again"} onPress={expired ? () => router.replace("/login") : load.reload} />
      </View>
    );
  }
  return load.data == null ? null : <>{children(load.data)}</>;
}

/** Small grey heading above a group of rows or fields. */
export const Label = ({ children }: { children: ReactNode }) => <Txt size={13} weight="600" tone={t.muted}>{children}</Txt>;

/** A big tap target row of two or three equal buttons (primary actions on a detail screen). */
export const Actions = ({ children }: { children: ReactNode }) => (
  <Tight.Provider value={Children.count(Children.toArray(children)) > 1}><View style={{ flexDirection: "row", gap: 10 }}>{Children.toArray(children).map((c, i) => <View key={i} style={{ flex: 1 }}>{c}</View>)}</View></Tight.Provider>
);
