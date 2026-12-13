import { Children, type ReactNode } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type TextInputProps } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, type Href } from "expo-router";
import { color, radius } from "@dhagabook/ui";
import { ApiError } from "./api";
import type { Loaded } from "./hooks";

/** Tiny design system: tokens come from @dhagabook/ui, sizes from the mobile design (390px canvas). */
export const t = {
  ...color,
  ink: color.text,
  muted: color.textMuted,
  line: color.border,
};
const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: t.bg },
  body: { padding: 16, paddingTop: 4, gap: 14 },
  bone: { backgroundColor: t.chartBar, borderRadius: 8 },
  header: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, paddingVertical: 8 },
  title: { flex: 1, fontSize: 22, fontWeight: "700", color: t.ink },
  icon: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: radius.lg },
  card: { backgroundColor: t.surface, borderWidth: 1, borderColor: t.line, borderRadius: radius.xl, padding: 14, gap: 10 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 60, paddingVertical: 8, borderTopWidth: 1, borderTopColor: t.line },
  chip: { paddingHorizontal: 14, minHeight: 36, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", borderWidth: 1 },
  btn: { minHeight: 48, borderRadius: radius.lg, alignItems: "center", justifyContent: "center", paddingHorizontal: 18, flexDirection: "row", gap: 8 },
  input: { minHeight: 48, borderRadius: radius.lg, borderWidth: 1, borderColor: t.line, backgroundColor: t.surface, paddingHorizontal: 14, fontSize: 15, color: t.ink },
  nav: { flexDirection: "row", backgroundColor: t.surface, borderTopWidth: 1, borderTopColor: t.line, paddingTop: 6, paddingBottom: 10, paddingHorizontal: 4 },
  navItem: { flex: 1, alignItems: "center", gap: 3, minHeight: 52, justifyContent: "center" },
  fab: { position: "absolute", right: 16, bottom: 80, minHeight: 52, borderRadius: radius.xl, backgroundColor: t.primary, paddingHorizontal: 20, justifyContent: "center" },
});

export const go = (href: string) => router.push(href as Href);
export const goBack = (fallback: string) => (router.canGoBack() ? router.back() : router.replace(fallback as Href));

export function Txt({ children, size = 14, weight = "400", tone = t.ink, style }: { children: ReactNode; size?: number; weight?: "400" | "500" | "600" | "700"; tone?: string; style?: object }) {
  return <Text style={[{ fontSize: size, fontWeight: weight, color: tone }, style]}>{children}</Text>;
}

const NAV = [["Home", "/home", "⌂"], ["Sell", "/invoices", "▤"], ["Stock", "/catalog", "▣"], ["Parties", "/parties", "☺"], ["More", "/menu", "≡"]] as const;
export type Tab = (typeof NAV)[number][0];

export function Screen({ children, tab, fab, scroll = true, title, back, right, bottom }: {
  children: ReactNode; tab?: Tab; fab?: { label: string; href: string }; scroll?: boolean;
  title?: string; back?: string; right?: ReactNode; bottom?: ReactNode;
}) {
  return (
    <SafeAreaView style={s.screen} edges={["top", "bottom"]}>
      {title ? <Header title={title} back={back} right={right} /> : null}
      {scroll ? <ScrollView contentContainerStyle={[s.body, fab ? { paddingBottom: 96 } : null]} keyboardShouldPersistTaps="handled">{children}</ScrollView> : <View style={[s.body, { flex: 1 }]}>{children}</View>}
      {fab ? <Pressable accessibilityRole="button" style={s.fab} onPress={() => go(fab.href)}><Text style={{ color: t.primaryOnColor, fontWeight: "700", fontSize: 15 }}>+ {fab.label}</Text></Pressable> : null}
      {bottom}
      {tab ? (
        <View style={s.nav}>
          {NAV.map(([label, href, glyph]) => (
            <Pressable key={label} accessibilityRole="tab" style={s.navItem} onPress={() => router.replace(href as Href)}>
              <View style={{ width: 56, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center", backgroundColor: label === tab ? t.primaryTint : "transparent" }}>
                <Text style={{ fontSize: 18, color: label === tab ? t.primary : t.muted }}>{glyph}</Text>
              </View>
              <Text style={{ fontSize: 11, fontWeight: label === tab ? "700" : "500", color: label === tab ? t.primary : t.muted }}>{label}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </SafeAreaView>
  );
}

function Header({ title, back, right }: { title: string; back?: string; right?: ReactNode }) {
  return (
    <View style={s.header}>
      {back ? <Pressable accessibilityLabel="Back" style={s.icon} onPress={() => goBack(back)}><Text style={{ fontSize: 22, color: t.ink }}>‹</Text></Pressable> : null}
      <Text style={s.title} numberOfLines={1}>{title}</Text>
      {right}
    </View>
  );
}

export const IconButton = ({ glyph, label, onPress }: { glyph: string; label: string; onPress: () => void }) => (
  <Pressable accessibilityLabel={label} style={s.icon} onPress={onPress}><Text style={{ fontSize: 18, color: t.ink }}>{glyph}</Text></Pressable>
);

export const Card = ({ children, title, action }: { children: ReactNode; title?: string; action?: { label: string; href: string } }) => (
  <View style={s.card}>
    {title ? <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}><Txt size={16} weight="700">{title}</Txt>{action ? <Pressable onPress={() => go(action.href)}><Txt size={13} weight="600" tone={t.primary}>{action.label}</Txt></Pressable> : null}</View> : null}
    {children}
  </View>
);

export function Row({ title, sub, right, rightSub, href, onPress, lead, first }: {
  title: string; sub?: string; right?: ReactNode; rightSub?: string; href?: string; onPress?: () => void; lead?: ReactNode; first?: boolean;
}) {
  const press = onPress ?? (href ? () => go(href) : undefined);
  return (
    <Pressable disabled={!press} onPress={press} style={[s.row, first ? { borderTopWidth: 0 } : null]}>
      {lead}
      <View style={{ flex: 1, gap: 2 }}>
        <Txt size={15} weight="600">{title}</Txt>
        {sub ? <Txt size={13} tone={t.muted}>{sub}</Txt> : null}
      </View>
      <View style={{ alignItems: "flex-end", gap: 4 }}>
        {typeof right === "string" ? <Txt size={14} weight="600">{right}</Txt> : right}
        {rightSub ? <Txt size={12} tone={t.muted}>{rightSub}</Txt> : null}
      </View>
      {href && right === undefined ? <Text style={{ color: t.muted, fontSize: 18 }}>›</Text> : null}
    </Pressable>
  );
}

export const Badge = ({ label, tone = "muted" }: { label: string; tone?: "muted" | "good" | "warn" }) => (
  <View style={{ alignSelf: "flex-end", paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.pill, backgroundColor: tone === "good" ? t.receive.bg : tone === "warn" ? t.pay.bg : t.primaryTint }}>
    <Text style={{ fontSize: 12, fontWeight: "600", color: tone === "good" ? t.receive.text : tone === "warn" ? t.pay.text : t.muted }}>{label}</Text>
  </View>
);

export function Chips<V extends string>({ items, value, onChange }: { items: { value: V; label: string }[]; value: V; onChange: (v: V) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }} style={{ flexGrow: 0 }}>
      {items.map((i) => (
        <Pressable key={i.value} accessibilityRole="button" onPress={() => onChange(i.value)}
          style={[s.chip, i.value === value ? { backgroundColor: t.primary, borderColor: t.primary } : { backgroundColor: t.surface, borderColor: t.line }]}>
          <Text style={{ fontSize: 13, fontWeight: "600", color: i.value === value ? t.primaryOnColor : t.ink }}>{i.label}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

export function Button({ label, onPress, kind = "primary", busy, disabled }: { label: string; onPress: () => void; kind?: "primary" | "ghost"; busy?: boolean; disabled?: boolean }) {
  const primary = kind === "primary";
  return (
    <Pressable accessibilityRole="button" disabled={disabled || busy} onPress={onPress}
      style={[s.btn, primary ? { backgroundColor: t.primary } : { backgroundColor: t.surface, borderWidth: 1, borderColor: t.line }, disabled ? { opacity: 0.5 } : null]}>
      {busy ? <ActivityIndicator color={primary ? t.primaryOnColor : t.primary} /> : null}
      <Text style={{ fontSize: 15, fontWeight: "700", color: primary ? t.primaryOnColor : t.primary }}>{label}</Text>
    </Pressable>
  );
}

export function Field({ label, ...props }: { label?: string } & TextInputProps) {
  return (
    <View style={{ gap: 6 }}>
      {label ? <Txt size={13} weight="600" tone={t.muted}>{label}</Txt> : null}
      <TextInput placeholderTextColor={t.muted} autoCapitalize="none" {...props} style={[s.input, props.style]} />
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
export function Async<T>({ load, children }: { load: Loaded<T>; children: (data: T) => ReactNode }) {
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
  return load.data === null ? null : <>{children(load.data)}</>;
}

/** Small grey heading above a group of rows or fields. */
export const Label = ({ children }: { children: ReactNode }) => <Txt size={13} weight="600" tone={t.muted}>{children}</Txt>;

/** A big tap target row of two or three equal buttons (primary actions on a detail screen). */
export const Actions = ({ children }: { children: ReactNode }) => (
  <View style={{ flexDirection: "row", gap: 10 }}>{Children.toArray(children).map((c, i) => <View key={i} style={{ flex: 1 }}>{c}</View>)}</View>
);
