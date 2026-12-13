import { useState, type ReactNode } from "react";
import { Modal, Pressable, ScrollView, View } from "react-native";
import { addDays } from "./forms";
import { todayIso } from "./format";
import { Ico } from "./icons";
import { Button, Chips, Field, Txt, t } from "./ui";

/** Bottom sheet shell with a title and close (X). Content scrolls. */
export function SheetFrame({ visible, title, onClose, children }: { visible: boolean; title: string; onClose: () => void; children: ReactNode }) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: "flex-end" }}>
        <Pressable accessibilityLabel="Close" onPress={onClose} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.35)" }} />
        <View style={{ backgroundColor: t.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingTop: 14, paddingBottom: 24, maxHeight: "88%", maxWidth: 520, width: "100%", alignSelf: "center" }}>
          <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 18 }}>
            <Txt size={18} weight="700" style={{ flex: 1 }}>{title}</Txt>
            <Pressable accessibilityLabel="Close" onPress={onClose} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}><Ico n="close" size={22} color={t.ink} /></Pressable>
          </View>
          <ScrollView contentContainerStyle={{ padding: 18, paddingTop: 6, gap: 12 }} keyboardShouldPersistTaps="handled">{children}</ScrollView>
        </View>
      </View>
    </Modal>
  );
}

/** A dropdown field: shows the chosen value, opens a searchable sheet. `options` are filtered on the phone; pass `onSearch` to search on the server instead. */
export function Select<V extends string>({ label, value, options, onChange, placeholder = "Choose", allowEmpty, emptyLabel = "None", onSearch }: {
  label?: string; value: V | ""; options: { value: V; label: string; sub?: string }[]; onChange: (v: V | "") => void; placeholder?: string; allowEmpty?: boolean; emptyLabel?: string; onSearch?: (q: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const cur = options.find((o) => o.value === value);
  const shown = onSearch ? options : options.filter((o) => `${o.label} ${o.sub ?? ""}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <View style={{ gap: 6 }}>
      {label ? <Txt size={13} weight="600" tone={t.muted}>{label}</Txt> : null}
      <Pressable accessibilityRole="button" accessibilityLabel={label ?? placeholder} onPress={() => { setQ(""); setOpen(true); }}
        style={{ minHeight: 48, borderRadius: 14, borderWidth: 1, borderColor: t.line, backgroundColor: t.surface, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Txt size={15} tone={cur ? t.ink : t.muted} style={{ flex: 1 }}>{cur?.label ?? placeholder}</Txt>
        <Ico n="chevron" size={18} color={t.muted} />
      </Pressable>
      <SheetFrame visible={open} title={label ?? placeholder} onClose={() => setOpen(false)}>
        <Field value={q} onChangeText={(x) => { setQ(x); onSearch?.(x); }} placeholder="Type to search" autoFocus />
        {allowEmpty ? <Pressable onPress={() => { onChange(""); setOpen(false); }} style={{ minHeight: 48, justifyContent: "center" }}><Txt tone={t.muted}>{emptyLabel}</Txt></Pressable> : null}
        {shown.map((o) => (
          <Pressable key={o.value} accessibilityRole="button" onPress={() => { onChange(o.value); setOpen(false); }} style={{ minHeight: 52, justifyContent: "center", borderTopWidth: 1, borderTopColor: t.line, paddingVertical: 6 }}>
            <Txt size={15} weight={o.value === value ? "700" : "500"} tone={o.value === value ? t.primary : t.ink}>{o.label}</Txt>
            {o.sub ? <Txt size={12} tone={t.muted}>{o.sub}</Txt> : null}
          </Pressable>
        ))}
        {shown.length === 0 ? <Txt tone={t.muted}>No match.</Txt> : null}
      </SheetFrame>
    </View>
  );
}

/** A date typed as yyyy-mm-dd with quick buttons (today, +7, +15, +30 days, minus a day / plus a day). */
export function DateField({ label, value, onChange, quick = [0, 7, 15, 30], optional }: { label?: string; value: string; onChange: (iso: string) => void; quick?: number[]; optional?: boolean }) {
  return (
    <View style={{ gap: 6 }}>
      <Field label={label} value={value} onChangeText={onChange} placeholder="yyyy-mm-dd" keyboardType="numbers-and-punctuation" />
      <Chips<string> value="" onChange={(v) => onChange(v === "clear" ? "" : addDays(todayIso(), Number(v)))}
        items={[...quick.map((d) => ({ value: String(d), label: d === 0 ? "Today" : `+${d} days` })), ...(optional ? [{ value: "clear", label: "Clear" }] : [])]} />
    </View>
  );
}

/** Quantity stepper: minus, a number you can type into, plus. */
export function Stepper({ value, onChange, step = 1, min = 0 }: { value: number; onChange: (n: number) => void; step?: number; min?: number }) {
  const [text, setText] = useState<string | null>(null);
  const btn = { width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: t.line, alignItems: "center", justifyContent: "center", backgroundColor: t.surface } as const;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
      <Pressable accessibilityLabel="Less" style={btn} onPress={() => onChange(Math.max(min, +(value - step).toFixed(3)))}><Txt size={20} weight="700">-</Txt></Pressable>
      <Field value={text ?? String(value)} onChangeText={(x) => { setText(x); const n = Number(x.replace(/,/g, "")); if (Number.isFinite(n) && x.trim() !== "") onChange(Math.max(min, n)); }} onBlur={() => setText(null)} keyboardType="decimal-pad" style={{ width: 76, textAlign: "center", paddingHorizontal: 4 }} />
      <Pressable accessibilityLabel="More" style={btn} onPress={() => onChange(+(value + step).toFixed(3))}><Txt size={20} weight="700">+</Txt></Pressable>
    </View>
  );
}

/** Status/sort chips with the same look everywhere, plus a sort row. */
export function SortChips<V extends string>({ value, onChange, items }: { value: V; onChange: (v: V) => void; items: { value: V; label: string }[] }) {
  return (<View style={{ gap: 6 }}><Txt size={12} weight="600" tone={t.muted}>Sort by</Txt><Chips value={value} onChange={onChange} items={items} /></View>);
}

export { Button };
