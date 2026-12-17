import { useState, type ReactNode } from "react";
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, TextInput, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import { Button, Field, Ico, Txt, t } from "./ui";
import { plusDays as addDaysIso } from "./sales-calc";

/** Bottom sheet that scrolls, with a pinned footer (for pickers and small forms on the bill screens). */
export function Sheet({ visible, title, onClose, children, footer }: { visible: boolean; title?: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1, justifyContent: "flex-end" }}>
        <Pressable accessibilityLabel="Close" onPress={onClose} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.35)" }} />
        <View style={{ backgroundColor: t.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 18, paddingBottom: 24, gap: 12, maxWidth: 520, width: "100%", alignSelf: "center", maxHeight: "88%" }}>
          {title ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Txt size={17} weight="700" style={{ flex: 1 }}>{title}</Txt>
              <Pressable accessibilityLabel="Close" onPress={onClose} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center", marginRight: -10 }}><Ico n="close" color={t.ink} /></Pressable>
            </View>
          ) : null}
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 10 }}>{children}</ScrollView>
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
      <Sheet visible={open} title={label ?? placeholder} onClose={close}>
        {options.length > 8 ? <Field value={q} onChangeText={setQ} placeholder="Search" /> : null}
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
  const commit = () => { if (text !== null) { const n = Number(text.replace(/,/g, "")); if (Number.isFinite(n) && n >= 0) onChange(n); setText(null); } };
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
      <Pressable accessibilityLabel="Less" accessibilityRole="button" onPress={() => onChange(Math.max(0, Math.round((value - step) * 1000) / 1000))} style={btn}><View style={{ width: 14, height: 2, borderRadius: 1, backgroundColor: t.ink }} /></Pressable>
      <TextInput accessibilityLabel="Quantity" value={text ?? String(value)} onChangeText={setText} onBlur={commit} onSubmitEditing={commit} onFocus={() => setText(String(value))} keyboardType="decimal-pad" selectTextOnFocus
        style={{ width: compact ? 52 : 60, height: size, textAlign: "center", fontSize: 15, fontWeight: "700", color: t.ink, borderRadius: 12, borderWidth: 1, borderColor: t.line, backgroundColor: t.surface, padding: 0 }} />
      <Pressable accessibilityLabel="More" accessibilityRole="button" onPress={() => onChange(Math.round((value + step) * 1000) / 1000)} style={btn}><Ico n="plus" size={18} color={t.ink} /></Pressable>
    </View>
  );
}

/** A reference number you can read at a glance and copy with one tap. */
export function CopyNumber({ text, size = 20 }: { text: string; size?: number }) {
  const [done, setDone] = useState(false);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Copy ${text}`} onPress={() => { void Clipboard.setStringAsync(text); setDone(true); setTimeout(() => setDone(false), 1500); }}
      style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 36 }}>
      <Txt size={size} weight="700" tone={t.ink}>{text}</Txt>
      <Txt size={12} weight="600" tone={t.primary}>{done ? "Copied" : "Copy"}</Txt>
    </Pressable>
  );
}

/** Label on the left, figure on the right: one line of a total. */
export const TotalLine = ({ label, value, big, tone, sub }: { label: string; value: string; big?: boolean; tone?: string; sub?: boolean }) => (
  <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", minHeight: sub ? 22 : 28 }}>
    <Txt size={big ? 16 : sub ? 13 : 14} weight={big ? "700" : "400"} tone={big ? t.ink : (tone ?? t.muted)}>{label}</Txt>
    <Txt size={big ? 22 : sub ? 13 : 14} weight={big ? "700" : sub ? "500" : "600"} tone={tone ?? t.ink}>{value}</Txt>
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

export { Button };

/** A date typed as yyyy-mm-dd with quick buttons (today, in 7 days...) so most dates take one tap. */
export function DateInput({ label, value, onChange, quick, from }: { label: string; value: string; onChange: (iso: string) => void; quick?: { label: string; days: number }[]; from: string }) {
  const bad = value !== "" && !/^\d{4}-\d{2}-\d{2}$/.test(value);
  return (
    <View style={{ gap: 6 }}>
      <Field label={label} value={value} onChangeText={onChange} keyboardType="numbers-and-punctuation" maxLength={10} placeholder="yyyy-mm-dd" />
      {bad ? <Txt size={12} tone={t.alert}>Use the form 2026-12-31.</Txt> : null}
      {quick ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {quick.map((q) => (
            <Pressable key={q.label} accessibilityRole="button" onPress={() => onChange(addDaysIso(from, q.days))} style={{ minHeight: 40, paddingHorizontal: 14, borderRadius: 20, borderWidth: 1, borderColor: t.line, alignItems: "center", justifyContent: "center", backgroundColor: t.surface }}>
              <Txt size={13} weight="600">{q.label}</Txt>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** One document in a list: the number first (big, with a copy button), then who and when, the amount and status on the right. */
export function DocRow({ number, party, sub, amount, badge, tone, first, selecting, selected, onPress, onLongPress }: {
  number: string; party: string; sub: string; amount: string; badge: string; tone: "muted" | "good" | "warn"; first?: boolean;
  selecting?: boolean; selected?: boolean; onPress: () => void; onLongPress?: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const bg = tone === "good" ? t.receive.bg : tone === "warn" ? t.pay.bg : t.primaryTint;
  const fg = tone === "good" ? t.receive.text : tone === "warn" ? t.pay.text : t.muted;
  return (
    <Pressable onPress={onPress} onLongPress={onLongPress} delayLongPress={350} accessibilityLabel={`${number} ${party}`}
      style={{ minHeight: 76, paddingVertical: 10, flexDirection: "row", alignItems: "center", gap: 12, borderTopWidth: first ? 0 : 1, borderTopColor: t.line, backgroundColor: selected ? t.primaryTint : "transparent" }}>
      {selecting ? (
        <View style={{ width: 24, height: 24, borderRadius: 7, borderWidth: 2, borderColor: selected ? t.primary : t.muted, backgroundColor: selected ? t.primary : "transparent", alignItems: "center", justifyContent: "center" }}>{selected ? <Ico n="check" size={14} color={t.primaryOnColor} stroke={3} /> : null}</View>
      ) : null}
      <View style={{ flex: 1, gap: 2 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Txt size={16} weight="700">{number}</Txt>
          {number ? (
            <Pressable accessibilityRole="button" accessibilityLabel={`Copy ${number}`} hitSlop={10} onPress={(e) => { e.stopPropagation?.(); void Clipboard.setStringAsync(number); setCopied(true); setTimeout(() => setCopied(false), 1400); }}>
              <Txt size={12} weight="600" tone={t.primary}>{copied ? "Copied" : "Copy"}</Txt>
            </Pressable>
          ) : null}
        </View>
        <Txt size={14} weight="500">{party}</Txt>
        <Txt size={12} tone={t.muted}>{sub}</Txt>
      </View>
      <View style={{ alignItems: "flex-end", gap: 4 }}>
        <Txt size={15} weight="700">{amount}</Txt>
        <View style={{ paddingHorizontal: 8, paddingVertical: 2, borderRadius: 12, backgroundColor: bg }}><Txt size={12} weight="600" tone={fg}>{badge}</Txt></View>
      </View>
    </Pressable>
  );
}
