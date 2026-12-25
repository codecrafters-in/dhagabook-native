import { type ReactNode } from "react";
import { Image, Pressable, Switch, TextInput, View } from "react-native";
import { Ico } from "./icons";
import { Select as FormSelect, SheetFrame } from "./ui-forms";
import { Txt, go, t } from "./ui";

export const API_BASE = process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:4000";
/** Image links from the API are relative to the API origin. */
export const imgUrl = (path: string | null | undefined): string | null => (path ? (/^https?:|^data:|^blob:|^file:/.test(path) ? path : `${API_BASE}${path}`) : null);

/** Bottom sheet that scrolls (shared SheetFrame look: title, X, scrolling body; `footer` stays at the bottom). */
export function BottomSheet({ visible, title, onClose, children, footer, action }: { visible: boolean; title?: string; onClose: () => void; children: ReactNode; footer?: ReactNode; action?: { label: string; onPress: () => void } }) {
  return <SheetFrame visible={visible} title={title ?? ""} onClose={onClose} footer={footer} action={action}>{children}</SheetFrame>;
}

export interface Choice { value: string; label: string; sub?: string }

/** One-of list in a sheet. Used for filters, sort and every dropdown on the forms. */
export function ChoiceSheet({ visible, title, value, options, onPick, onClose }: { visible: boolean; title: string; value: string; options: Choice[]; onPick: (v: string) => void; onClose: () => void }) {
  return (
    <BottomSheet visible={visible} title={title} onClose={onClose}>
      {options.map((o) => (
        <Pressable key={o.value} accessibilityRole="button" accessibilityState={{ selected: o.value === value }} onPress={() => { onPick(o.value); onClose(); }}
          style={{ minHeight: 48, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, borderRadius: 12, backgroundColor: o.value === value ? t.primaryTint : "transparent" }}>
          <View style={{ flex: 1 }}><Txt size={15} weight={o.value === value ? "700" : "500"}>{o.label}</Txt>{o.sub ? <Txt size={12} tone={t.muted}>{o.sub}</Txt> : null}</View>
          {o.value === value ? <Txt size={13} weight="700" tone={t.primary}>Selected</Txt> : null}
        </Pressable>
      ))}
    </BottomSheet>
  );
}

/** A dropdown: the shared searchable Select from ui-forms; an option with value "" acts as "None". */
export function Select({ label, value, options, onChange, placeholder }: { label: string; value: string; options: Choice[]; onChange: (v: string) => void; placeholder?: string }) {
  const empty = options.find((o) => o.value === "");
  return <FormSelect<string> label={label} value={value} options={options.filter((o) => o.value !== "")} onChange={onChange} placeholder={placeholder ?? empty?.label ?? "Choose"} allowEmpty={!!empty} emptyLabel={empty?.label} />;
}

/** Yes/no switch with a label. */
export function Toggle({ label, hint, value, onChange }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <Pressable accessibilityRole="switch" accessibilityState={{ checked: value }} onPress={() => onChange(!value)} style={{ minHeight: 48, flexDirection: "row", alignItems: "center", gap: 12 }}>
      <View style={{ flex: 1 }}><Txt size={15} weight="600">{label}</Txt>{hint ? <Txt size={12} tone={t.muted}>{hint}</Txt> : null}</View>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: t.primary, false: t.line }} />
    </Pressable>
  );
}

/** Multi-pick chips (colours, widths, party types). */
export function MultiChips({ items, picked, onChange }: { items: { value: string; label: string; hex?: string | null }[]; picked: string[]; onChange: (v: string[]) => void }) {
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      {items.map((i) => {
        const on = picked.includes(i.value);
        return (
          <Pressable key={i.value} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => onChange(on ? picked.filter((x) => x !== i.value) : [...picked, i.value])}
            style={{ minHeight: 40, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: on ? t.primary : t.surface, borderColor: on ? t.primary : t.line }}>
            {i.hex ? <View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: i.hex, borderWidth: 1, borderColor: t.line }} /> : null}
            <Txt size={13} weight="600" tone={on ? t.primaryOnColor : t.ink}>{i.label}</Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

/** One-of choices as equal boxes, two in a row. The screen decides what tapping the chosen one again does. */
export function Tiles({ items, value, onChange }: { items: { value: string; label: string }[]; value: string; onChange: (v: string) => void }) {
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 10 }}>
      {items.map((i) => {
        const on = i.value === value;
        return (
          <Pressable key={i.value} accessibilityRole="radio" accessibilityLabel={i.label} accessibilityState={{ checked: on }} onPress={() => onChange(i.value)}
            style={{ width: "48.5%", minHeight: 48, borderRadius: 14, borderWidth: 1, borderColor: on ? t.primary : t.line, backgroundColor: on ? t.primaryTint : t.surface, flexDirection: "row", alignItems: "center", paddingHorizontal: 12, gap: 6 }}>
            <Txt size={13} weight={on ? "700" : "500"} tone={on ? t.primary : t.ink} style={{ flex: 1 }}>{i.label}</Txt>{on ? <Ico n="check" size={16} color={t.primary} stroke={2.4} /> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

/** One-of choices as full lines with a round mark, for longer lists. `inset` marks a line that belongs to the one above. */
export function Lines({ items, value, onChange }: { items: { value: string; label: string; inset?: boolean }[]; value: string; onChange: (v: string) => void }) {
  return (
    <View style={{ borderWidth: 1, borderColor: t.line, borderRadius: 16, overflow: "hidden" }}>
      {items.map((i, n) => {
        const on = i.value === value;
        return (
          <Pressable key={i.value} accessibilityRole="radio" accessibilityLabel={i.label} accessibilityState={{ checked: on }} onPress={() => onChange(i.value)}
            style={{ minHeight: 48, flexDirection: "row", alignItems: "center", gap: 10, paddingRight: 14, paddingLeft: i.inset ? 32 : 14, borderTopWidth: n ? 1 : 0, borderTopColor: t.line, backgroundColor: on ? t.primaryTint : t.surface }}>
            <Txt size={14} weight={on ? "700" : "500"} tone={on ? t.primary : t.ink} style={{ flex: 1 }}>{i.label}</Txt>
            <View style={{ width: 20, height: 20, borderRadius: 10, borderWidth: on ? 6 : 1.5, borderColor: on ? t.primary : "#A9BDB3", backgroundColor: t.surface }} />
          </Pressable>
        );
      })}
    </View>
  );
}

/** A card that opens and closes; on a detail screen the heading has an Edit link that goes straight to that part of the form. */
export function Section({ title, open, onToggle, children, hint }: { title: string; open: boolean; onToggle: () => void; children: ReactNode; hint?: string }) {
  return (
    <View style={{ backgroundColor: t.surface, borderWidth: 1, borderColor: t.line, borderRadius: 20, overflow: "hidden" }}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={onToggle} style={{ minHeight: 52, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <View style={{ flex: 1 }}><Txt size={16} weight="700">{title}</Txt>{!open && hint ? <Txt size={12} tone={t.muted}>{hint}</Txt> : null}</View>
        <Ico n={open ? "chevron" : "edit"} size={18} color={t.primary} />
      </Pressable>
      {open ? <View style={{ padding: 14, paddingTop: 2, gap: 12 }}>{children}</View> : null}
    </View>
  );
}

/** Card with a heading and an Edit link. */
export function EditCard({ title, href, children }: { title: string; href?: string; children: ReactNode }) {
  return (
    <View style={{ backgroundColor: t.surface, borderWidth: 1, borderColor: t.line, borderRadius: 20, padding: 14, gap: 8 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", minHeight: 28 }}>
        <Txt size={16} weight="700">{title}</Txt>
        {href ? <Pressable accessibilityRole="button" accessibilityLabel={`Edit ${title}`} onPress={() => go(href)} hitSlop={10} style={{ minHeight: 32, justifyContent: "center" }}><Ico n="edit" size={18} color={t.primary} /></Pressable> : null}
      </View>
      {children}
    </View>
  );
}

export const KV = ({ k, v }: { k: string; v: string }) => (
  <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 12, minHeight: 28 }}><Txt size={13} tone={t.muted}>{k}</Txt><Txt size={14} weight="600" style={{ flexShrink: 1, textAlign: "right" }}>{v || "-"}</Txt></View>
);

/** Product or party photo with a grey box when there is none. */
export function Thumb({ uri, size = 52, radius = 12, fill }: { uri: string | null | undefined; size?: number; radius?: number; /** A square as wide as its card. */ fill?: boolean }) {
  const u = imgUrl(uri), box = { ...(fill ? { width: "100%" as const, aspectRatio: 1 } : { width: size, height: size }), borderRadius: radius };
  return u ? <Image source={{ uri: u }} style={{ ...box, backgroundColor: t.chartBar }} resizeMode="cover" accessibilityIgnoresInvertColors />
    : <View style={{ ...box, backgroundColor: t.primaryTint, alignItems: "center", justifyContent: "center" }}><Ico n="image" size={fill ? 34 : Math.round(size * 0.42)} color="#8DBBAA" /></View>;
}

/** Grid or list, as two small icons. */
export function ViewSwitch({ value, onChange }: { value: "grid" | "list"; onChange: (v: "grid" | "list") => void }) {
  return (
    <View style={{ flexDirection: "row", borderWidth: 1, borderColor: t.line, borderRadius: 12, backgroundColor: t.surface, padding: 3 }}>
      {(["grid", "list"] as const).map((v) => (
        <Pressable key={v} accessibilityRole="button" accessibilityLabel={v === "grid" ? "Grid" : "List"} accessibilityState={{ selected: v === value }} hitSlop={{ top: 6, bottom: 6 }} onPress={() => onChange(v)}
          style={{ width: 40, height: 32, borderRadius: 9, alignItems: "center", justifyContent: "center", backgroundColor: v === value ? t.primaryTint : "transparent" }}><Ico n={v} size={18} color={v === value ? t.primary : t.muted} /></Pressable>
      ))}
    </View>
  );
}

const inBox = { width: 44, height: 46, alignItems: "center", justifyContent: "center" } as const;
/** Search box with its icon, a cross to empty it and (when given) the scanner inside; the filter button beside it shows how many filters are on. */
export function SearchBar({ value, onChange, placeholder, onFilters, active, onScan }: { value: string; onChange: (v: string) => void; placeholder: string; onFilters?: () => void; active?: number; onScan?: () => void }) {
  return (
    <View style={{ flexDirection: "row", gap: 10 }}>
      <View style={{ flex: 1, height: 48, flexDirection: "row", alignItems: "center", borderRadius: 14, borderWidth: 1, borderColor: t.line, backgroundColor: t.surface, paddingLeft: 14 }}>
        <Ico n="search" size={19} color={t.muted} />
        <TextInput accessibilityLabel={placeholder} value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor={t.muted} autoCapitalize="none" autoCorrect={false} returnKeyType="search" style={{ flex: 1, minWidth: 0, height: 46, paddingHorizontal: 10, fontSize: 15, color: t.ink }} />
        {value ? <Pressable accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => onChange("")} style={inBox}><Ico n="close" size={17} color={t.muted} /></Pressable>
          : onScan ? <Pressable accessibilityRole="button" accessibilityLabel="Scan" onPress={onScan} style={inBox}><Ico n="scan" size={20} color={t.primary} /></Pressable> : null}
      </View>
      {onFilters ? (
        <Pressable accessibilityRole="button" accessibilityLabel={active ? `Filters (${active})` : "Filters"} onPress={onFilters}
          style={{ width: 48, height: 48, borderRadius: 14, borderWidth: 1, borderColor: active ? t.primary : t.line, backgroundColor: active ? t.primaryTint : t.surface, alignItems: "center", justifyContent: "center" }}>
          <Ico n="filter" size={20} color={active ? t.primary : t.ink} />
          {active ? <View style={{ position: "absolute", top: -6, right: -6, minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 5, backgroundColor: t.primary, alignItems: "center", justifyContent: "center" }}><Txt size={11} weight="700" tone={t.primaryOnColor}>{active}</Txt></View> : null}
        </Pressable>
      ) : null}
    </View>
  );
}
