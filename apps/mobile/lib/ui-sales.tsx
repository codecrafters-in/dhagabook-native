import { useState, type ReactNode } from "react";
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, TextInput, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import { Badge, Field, Ico, InCard, Txt, t, useBareRow } from "./ui";
import { DateBox } from "./ui-forms";
import { plusDays as addDaysIso } from "./sales-calc";

/** Bottom sheet that scrolls, with a pinned footer (for pickers and small forms on the bill screens). */
export function Sheet({ visible, title, onClose, children, top, footer }: { visible: boolean; title?: string; onClose: () => void; children: ReactNode; /** A search box: it stays in place while what it finds scrolls, and the sheet keeps its height. */ top?: ReactNode; footer?: ReactNode }) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1, justifyContent: "flex-end" }}>
        <Pressable accessibilityLabel="Close" onPress={onClose} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.35)" }} />
        <View style={{ backgroundColor: t.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 18, paddingBottom: 24, gap: 12, maxWidth: 520, width: "100%", alignSelf: "center", maxHeight: "88%", height: top ? "88%" : undefined }}>
          {title ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Txt size={17} weight="700" style={{ flex: 1 }}>{title}</Txt>
              <Pressable accessibilityLabel="Close" onPress={onClose} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center", marginRight: -10 }}><Ico n="close" color={t.ink} /></Pressable>
            </View>
          ) : null}
          {top}
          <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode={top ? "on-drag" : "none"} contentContainerStyle={{ gap: 10 }}><InCard.Provider value={true}>{children}</InCard.Provider></ScrollView>
          {footer}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export interface Opt { value: string; label: string; sub?: string }

/** A dropdown: looks like a field, opens a sheet with the choices (and a search box when there are many). */
export function Pick({ label, value, options, onChange, placeholder = "Choose", allowEmpty, emptyLabel = "None", hint }: {
  label?: string; value: string; options: Opt[]; onChange: (v: string) => void; placeholder?: string; allowEmpty?: boolean; emptyLabel?: string; hint?: string;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const cur = options.find((o) => o.value === value);
  const shown = q.trim() ? options.filter((o) => `${o.label} ${o.sub ?? ""}`.toLowerCase().includes(q.trim().toLowerCase())) : options;
  const close = () => { setOpen(false); setQ(""); };
  return (
    <View style={{ gap: 6 }}>
      {label ? <Txt size={13} weight="600" tone={t.muted}>{label}</Txt> : null}
      <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={() => setOpen(true)}
        style={{ minHeight: 48, borderRadius: 14, borderWidth: 1, borderColor: t.line, backgroundColor: t.surface, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Txt size={15} tone={cur ? t.ink : t.muted} style={{ flex: 1 }}>{cur?.label ?? placeholder}</Txt>
        <Ico n="chevron" size={18} color={t.muted} />
      </Pressable>
      {hint ? <Txt size={12} tone={t.muted}>{hint}</Txt> : null}
      <Sheet visible={open} title={label ?? placeholder} onClose={close} top={options.length > 8 ? <Field value={q} onChangeText={setQ} placeholder="Search" /> : undefined}>
        {allowEmpty ? <Choice label={emptyLabel} on={!value} onPress={() => { onChange(""); close(); }} /> : null}
        {shown.map((o) => <Choice key={o.value} label={o.label} sub={o.sub} on={o.value === value} onPress={() => { onChange(o.value); close(); }} />)}
        {shown.length === 0 ? <Txt size={13} tone={t.muted}>Nothing found.</Txt> : null}
      </Sheet>
    </View>
  );
}

function Choice({ label, sub, on, onPress }: { label: string; sub?: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={{ minHeight: 48, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8, flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: on ? t.primaryTint : "transparent" }}>
      <View style={{ flex: 1 }}>
        <Txt size={15} weight={on ? "700" : "500"}>{label}</Txt>
        {sub ? <Txt size={12} tone={t.muted}>{sub}</Txt> : null}
      </View>
      {on ? <Ico n="check" size={18} color={t.primary} /> : null}
    </Pressable>
  );
}

/** Quantity with minus and plus (44px buttons) and a box you can type in. `onChange` gets the new quantity. */
export function Qty({ value, onChange, step = 1, compact }: { value: number; onChange: (n: number) => void; step?: number; compact?: boolean }) {
  const [text, setText] = useState<string | null>(null);
  const size = compact ? 40 : 44;
  const btn = { width: size, height: size, alignItems: "center", justifyContent: "center", borderRadius: 12, borderWidth: 1, borderColor: t.line, backgroundColor: t.surface } as const;
  // A quantity counts while it is typed, so closing the sheet straight away does not lose it; 0 waits, as it takes the line off.
  const typed = (x: string) => { setText(x); const n = Number(x.replace(/,/g, "")); if (n > 0 && Number.isFinite(n)) onChange(n); };
  const commit = () => { if (text !== null) { const n = Number(text.replace(/,/g, "")); if (Number.isFinite(n) && n >= 0) onChange(n); setText(null); } };
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
      <Pressable accessibilityLabel="Less" accessibilityRole="button" onPress={() => onChange(Math.max(0, Math.round((value - step) * 1000) / 1000))} style={btn}><View style={{ width: 14, height: 2, borderRadius: 1, backgroundColor: t.ink }} /></Pressable>
      <TextInput accessibilityLabel="Quantity" value={text ?? String(value)} onChangeText={typed} onBlur={commit} onSubmitEditing={commit} onFocus={() => setText(String(value))} keyboardType="decimal-pad" selectTextOnFocus
        style={{ width: compact ? 52 : 60, height: size, textAlign: "center", fontSize: 15, fontWeight: "700", color: t.ink, borderRadius: 12, borderWidth: 1, borderColor: t.line, backgroundColor: t.surface, padding: 0 }} />
      <Pressable accessibilityLabel="More" accessibilityRole="button" onPress={() => onChange(Math.round((value + step) * 1000) / 1000)} style={btn}><Ico n="plus" size={18} color={t.ink} /></Pressable>
    </View>
  );
}

/** A number typed by hand: what is typed stays as typed ("12." on the way to 12.50) and counts at once. */
function useTyped(value: number, onChange: (n: number) => void, max = Infinity) {
  const [text, setText] = useState<string | null>(null);
  return {
    value: text ?? (value ? String(value) : ""), onBlur: () => setText(null),
    onChangeText: (x: string) => { const v = x.replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1"), n = Number(v); setText(v); if (Number.isFinite(n)) onChange(Math.min(max, n)); },
  };
}
export function NumField({ label, value, onChange, max }: { label: string; value: number; onChange: (n: number) => void; max?: number }) {
  return <Field label={label} {...useTyped(value, onChange, max)} placeholder="0" keyboardType="decimal-pad" selectTextOnFocus />;
}
/** The price of one, right on the line of the bill: tap it and type another. */
export function PriceBox({ value, onChange, name, unit }: { value: number; onChange: (n: number) => void; name: string; unit?: string }) {
  const typed = useTyped(value, onChange);
  return (
    <View style={{ flex: 1, height: 44, flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 12, borderWidth: 1, borderColor: value > 0 ? t.line : t.alert, backgroundColor: t.surface, paddingHorizontal: 10 }}>
      <Txt size={15} tone={t.muted}>₹</Txt>
      <TextInput accessibilityLabel={`Price of ${name}`} {...typed} placeholder="Price" placeholderTextColor={t.alert} keyboardType="decimal-pad" selectTextOnFocus style={{ flex: 1, minWidth: 0, height: 42, fontSize: 15, fontWeight: "700", color: t.ink, padding: 0 }} />
      {unit ? <Txt size={12} tone={t.muted} lines={1}>{`/ ${unit}`}</Txt> : null}
    </View>
  );
}

/** A reference number you can read at a glance and copy with one tap. */
export function CopyNumber({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Copy ${text}`} hitSlop={10} onPress={() => { void Clipboard.setStringAsync(text); setDone(true); setTimeout(() => setDone(false), 1500); }}
      style={{ flexDirection: "row", alignItems: "center", gap: 5, minHeight: 24 }}>
      <Txt size={13} weight="600" tone={done ? t.primary : t.ink}>{done ? "Copied" : text}</Txt>
      <Ico n={done ? "check" : "copy"} size={13} color={done ? t.primary : t.muted} />
    </Pressable>
  );
}

/** Label on the left, figure on the right: one line of a total. */
export const TotalLine = ({ label, value, big, tone, sub }: { label: string; value: string; big?: boolean; tone?: string; sub?: boolean }) => (
  <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", minHeight: sub ? 18 : 22 }}>
    <Txt size={big ? 15 : sub ? 13 : 14} weight={big ? "700" : "400"} tone={big ? t.ink : (tone ?? t.muted)}>{label}</Txt>
    <Txt size={big ? 17 : sub ? 13 : 14} weight={big ? "700" : sub ? "500" : "600"} tone={tone ?? t.ink}>{value}</Txt>
  </View>
);

/** Two to four choices side by side, always one row (B2B or B2C, percent or rupees). */
export function Seg<V extends string>({ items, value, onChange }: { items: { value: V; label: string }[]; value: V; onChange: (v: V) => void }) {
  return (
    <View style={{ flexDirection: "row", backgroundColor: t.bg, borderRadius: 14, borderWidth: 1, borderColor: t.line, padding: 3, gap: 3 }}>
      {items.map((i) => (
        <Pressable key={i.value} accessibilityRole="button" accessibilityState={{ selected: i.value === value }} onPress={() => onChange(i.value)}
          style={{ flex: 1, minHeight: 42, borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: i.value === value ? t.primary : "transparent" }}>
          <Txt size={14} weight="600" tone={i.value === value ? t.primaryOnColor : t.ink}>{i.label}</Txt>
        </Pressable>
      ))}
    </View>
  );
}

/** A small section that opens and closes (extra bill details stay out of the way until needed). */
export function Fold({ title, summary, children, open: start = false }: { title: string; summary?: string; children: ReactNode; open?: boolean }) {
  const [open, setOpen] = useState(start);
  return (
    <View style={{ backgroundColor: t.surface, borderWidth: 1, borderColor: t.line, borderRadius: 20, overflow: "hidden" }}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={{ minHeight: 56, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", gap: 10 }}>
        <View style={{ flex: 1 }}>
          <Txt size={15} weight="700">{title}</Txt>
          {!open && summary ? <Txt size={12} tone={t.muted}>{summary}</Txt> : null}
        </View>
        <View style={{ transform: [{ rotate: open ? "180deg" : "0deg" }] }}><Ico n="chevron" size={18} color={t.muted} /></View>
      </Pressable>
      {open ? <View style={{ padding: 14, paddingTop: 2, gap: 12 }}>{children}</View> : null}
    </View>
  );
}


/** A date chosen on a calendar, with quick days counted from `from` (due in 30 days...). */
export function DateInput({ label, value, onChange, quick, from }: { label: string; value: string; onChange: (iso: string) => void; quick?: { label: string; days: number }[]; from: string }) {
  return <DateBox label={label} value={value} onChange={onChange} quick={quick?.map((q) => ({ label: q.label, iso: addDaysIso(from, q.days) }))} />;
}

/** One document in a list: who, its number (with a copy button) and date, the amount and status on the right. */
export function DocRow({ number, party, sub, amount, badge, tone = "muted", note, plain, selecting, selected, onPress, onLongPress, action }: {
  number: string; party: string; sub: string; amount: string; badge?: string; tone?: "muted" | "good" | "warn"; /** A small line under the badge. */ note?: string; /** The number is already the title. */ plain?: boolean;
  selecting?: boolean; selected?: boolean; onPress: () => void; onLongPress?: () => void; /** One thing to do right here, such as paying a bill. */ action?: { label: string; onPress: () => void };
}) {
  const [copied, setCopied] = useState(false), bare = useBareRow();
  return (
    <Pressable onPress={onPress} onLongPress={onLongPress} delayLongPress={350} accessibilityLabel={`${number} ${party}`} accessibilityState={selecting ? { selected: !!selected } : undefined}
      style={[{ minHeight: 76, paddingVertical: 12, flexDirection: "row", alignItems: "center", gap: 12 }, bare, selected ? { backgroundColor: t.primaryTint, borderColor: t.primary } : null]}>
      {selecting ? (
        <View style={{ width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: selected ? t.primary : t.muted, backgroundColor: selected ? t.primary : "transparent", alignItems: "center", justifyContent: "center" }}>{selected ? <Ico n="check" size={14} color={t.primaryOnColor} stroke={3} /> : null}</View>
      ) : null}
      <View style={{ flex: 1, gap: 3 }}>
        <Txt size={15} weight="700" lines={2}>{party}</Txt>
        {plain ? null : <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Txt size={13} weight="600" lines={1} style={{ flexShrink: 1 }}>{number}</Txt>
          {number && number !== "Draft" && !selecting ? (
            <Pressable accessibilityRole="button" accessibilityLabel={`Copy ${number}`} hitSlop={10} onPress={(e) => { e.stopPropagation?.(); void Clipboard.setStringAsync(number); setCopied(true); setTimeout(() => setCopied(false), 1400); }}>
              <Txt size={12} weight="600" tone={t.primary}>{copied ? "Copied" : "Copy"}</Txt>
            </Pressable>
          ) : null}
        </View>}
        <Txt size={12} tone={t.muted} lines={2}>{sub}</Txt>
      </View>
      <View style={{ alignItems: "flex-end", gap: 5 }}>
        <Txt size={15} weight="700">{amount}</Txt>
        {badge ? <Badge label={badge} tone={tone} /> : null}
        {note ? <Txt size={12} tone={t.muted}>{note}</Txt> : null}
        {action && !selecting ? (
          <Pressable accessibilityRole="button" accessibilityLabel={action.label} hitSlop={8} onPress={(e) => { e.stopPropagation?.(); action.onPress(); }} style={{ minHeight: 32, justifyContent: "center", paddingHorizontal: 14, borderRadius: 10, borderWidth: 1, borderColor: t.primary }}>
            <Txt size={13} weight="700" tone={t.primary}>{action.label}</Txt>
          </Pressable>
        ) : null}
      </View>
    </Pressable>
  );
}
