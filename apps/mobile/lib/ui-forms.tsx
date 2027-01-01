import { useState, type ReactNode } from "react";
import { Modal, Pressable, ScrollView, View } from "react-native";
import { addDays } from "./forms";
import { LONG, shortDate, todayIso } from "./format";
import { addMonths, monthName } from "./staff-logic";
import { Ico } from "./icons";
import { friendlyError } from "./errors";
import { Lift, useFieldInView } from "./keyboard";
import { Button, Chips, Field, InCard, Note, Txt, t } from "./ui";

/** Bottom sheet shell with a title and close (X). Content scrolls. */
export function SheetFrame({ visible, title, onClose, children, top, footer, action }: { visible: boolean; title: string; onClose: () => void; children: ReactNode; /** A search box: it stays in place while what it finds scrolls, and the sheet keeps its height. */ top?: ReactNode; /** Buttons that stay at the bottom while the content scrolls. */ footer?: ReactNode; /** A small text button beside the close cross. */ action?: { label: string; onPress: () => void } }) {
  const { scroll, content } = useFieldInView();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Lift style={{ justifyContent: "flex-end" }}>
        <Pressable accessibilityLabel="Close" onPress={onClose} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.35)" }} />
        <View style={{ backgroundColor: t.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingTop: 14, paddingBottom: footer ? 0 : 24, maxHeight: "88%", height: top ? "88%" : undefined, maxWidth: 520, width: "100%", alignSelf: "center" }}>
          <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 18 }}>
            <Txt size={18} weight="700" style={{ flex: 1 }}>{title}</Txt>
            {action ? <Pressable accessibilityRole="button" onPress={action.onPress} style={{ height: 44, justifyContent: "center", paddingHorizontal: 8 }}><Txt size={14} weight="700" tone={t.primary}>{action.label}</Txt></Pressable> : null}
            <Pressable accessibilityLabel="Close" onPress={onClose} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}><Ico n="close" size={22} color={t.ink} /></Pressable>
          </View>
          {top ? <View style={{ paddingHorizontal: 18, paddingTop: 6, paddingBottom: 6, gap: 10 }}>{top}</View> : null}
          <ScrollView {...scroll} keyboardShouldPersistTaps="handled" keyboardDismissMode={top ? "on-drag" : "none"}><View {...content} style={{ padding: 18, paddingTop: 6, gap: 12 }}><InCard.Provider value={true}>{children}</InCard.Provider></View></ScrollView>
          {footer ? <View style={{ paddingHorizontal: 18, paddingTop: 12, paddingBottom: 22, borderTopWidth: 1, borderTopColor: t.line }}>{footer}</View> : null}
        </View>
      </Lift>
    </Modal>
  );
}

/** A dropdown field: shows the chosen value, opens a searchable sheet. `options` are filtered on the phone; pass `onSearch` to search on the server instead. */
export function Select<V extends string>({ label, value, options, onChange, placeholder = "Choose", allowEmpty, emptyLabel = "None", onSearch, onCreate }: {
  label?: string; value: V | ""; options: { value: V; label: string; sub?: string }[]; onChange: (v: V | "") => void; placeholder?: string; allowEmpty?: boolean; emptyLabel?: string; onSearch?: (q: string) => void; /** A name that is not in the list can be added right here; gives back its value, which is then chosen. */ onCreate?: (name: string) => Promise<V>;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const cur = options.find((o) => o.value === value), name = q.trim(), fresh = !!onCreate && !!name && !options.some((o) => o.label.toLowerCase() === name.toLowerCase());
  async function create() {
    if (!onCreate || busy) return;
    setBusy(true); setErr("");
    try { onChange(await onCreate(name)); setOpen(false); } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); }
  }
  const shown = onSearch ? options : options.filter((o) => `${o.label} ${o.sub ?? ""}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <View style={{ gap: 6 }}>
      {label ? <Txt size={13} weight="600" tone={t.muted}>{label}</Txt> : null}
      <Pressable accessibilityRole="button" accessibilityLabel={label ?? placeholder} onPress={() => { setQ(""); onSearch?.(""); setErr(""); setOpen(true); }}
        style={{ minHeight: 48, borderRadius: 14, borderWidth: 1, borderColor: t.line, backgroundColor: t.surface, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Txt size={15} tone={cur ? t.ink : t.muted} style={{ flex: 1 }}>{cur?.label ?? placeholder}</Txt>
        <Ico n="chevron" size={18} color={t.muted} />
      </Pressable>
      <SheetFrame visible={open} title={label ?? placeholder} onClose={() => setOpen(false)}
        top={onSearch || onCreate || options.length > 8 ? <Field value={q} onChangeText={(x) => { setQ(x); setErr(""); onSearch?.(x); }} placeholder={onCreate ? "Search, or type a new name" : "Type to search"} onSubmitEditing={fresh && !shown.length ? () => void create() : undefined} autoCapitalize={onCreate ? "words" : "none"} /> : undefined}>
        {fresh ? <Button kind="ghost" icon="plus" label={`Add "${name}"`} onPress={() => void create()} busy={busy} /> : null}
        {err ? <Note bad>{err}</Note> : null}
        {allowEmpty ? <Pressable onPress={() => { onChange(""); setOpen(false); }} style={{ minHeight: 48, justifyContent: "center" }}><Txt tone={t.muted}>{emptyLabel}</Txt></Pressable> : null}
        {shown.map((o) => (
          <Pressable key={o.value} accessibilityRole="button" onPress={() => { onChange(o.value); setOpen(false); }} style={{ minHeight: 52, justifyContent: "center", borderTopWidth: 1, borderTopColor: t.line, paddingVertical: 6 }}>
            <Txt size={15} weight={o.value === value ? "700" : "500"} tone={o.value === value ? t.primary : t.ink}>{o.label}</Txt>
            {o.sub ? <Txt size={12} tone={t.muted}>{o.sub}</Txt> : null}
          </Pressable>
        ))}
        {shown.length === 0 && !fresh ? <Txt tone={t.muted}>No match.</Txt> : null}
      </SheetFrame>
    </View>
  );
}

const DAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const pad = (n: number) => String(n).padStart(2, "0");
/** The cells of a month, Sunday first: empty strings before the 1st, then yyyy-mm-dd. */
function monthCells(month: string): string[] {
  const y = Number(month.slice(0, 4)), m = Number(month.slice(5, 7));
  return [...Array.from({ length: new Date(y, m - 1, 1).getDay() }, () => ""), ...Array.from({ length: new Date(y, m, 0).getDate() }, (_, i) => `${month}-${pad(i + 1)}`)];
}

const boxStyle = { minHeight: 48, borderRadius: 14, borderWidth: 1, borderColor: t.line, backgroundColor: t.surface, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", gap: 8 } as const;
const arrow = { width: 44, height: 44, alignItems: "center", justifyContent: "center" } as const;

/** Tap to open a calendar and tap the day. `quick` are one-tap days shown above it; tapping the month name jumps to any month. */
export function DateBox({ label, value, onChange, quick = [], optional, min, max }: { label?: string; value: string; onChange: (iso: string) => void; quick?: { label: string; iso: string }[]; optional?: boolean; min?: string; max?: string }) {
  const [open, setOpen] = useState(false), [month, setMonth] = useState(todayIso().slice(0, 7)), [months, setMonths] = useState(false);
  const ok = /^\d{4}-\d{2}-\d{2}$/.test(value), today = todayIso(), pick = (iso: string) => { onChange(iso); setOpen(false); };
  const cells = monthCells(month), year = Number(month.slice(0, 4)), move = (by: number) => setMonth(addMonths(month, months ? by * 12 : by));
  return (
    <View style={{ gap: 6 }}>
      {label ? <Txt size={13} weight="600" tone={t.muted}>{label}</Txt> : null}
      <Pressable accessibilityRole="button" accessibilityLabel={`${label ?? "Date"}: ${ok ? shortDate(value, true) : "not set"}`} onPress={() => { setMonth((ok ? value : today).slice(0, 7)); setMonths(false); setOpen(true); }} style={boxStyle}>
        <Txt size={15} tone={ok ? t.ink : t.muted} style={{ flex: 1 }}>{ok ? shortDate(value, true) : "Choose a date"}</Txt>
        <Ico n="calendar" size={18} color={t.muted} />
      </Pressable>
      <SheetFrame visible={open} title={label || "Choose a date"} onClose={() => setOpen(false)}>
        {quick.length ? <Chips<string> value={value} onChange={pick} items={quick.map((q) => ({ value: q.iso, label: q.label }))} /> : null}
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          <Pressable accessibilityRole="button" accessibilityLabel={months ? "Year before" : "Month before"} onPress={() => move(-1)} style={arrow}><Ico n="back" size={22} color={t.ink} /></Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Choose the month" onPress={() => setMonths(!months)} style={{ flex: 1, minHeight: 44, flexDirection: "row", gap: 6, alignItems: "center", justifyContent: "center" }}><Txt size={16} weight="700">{months ? String(year) : monthName(month)}</Txt><Ico n="chevron" size={16} color={t.muted} /></Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={months ? "Year after" : "Month after"} onPress={() => move(1)} style={arrow}><Ico n="next" size={22} color={t.ink} /></Pressable>
        </View>
        {months ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
            {LONG.map((m, i) => { const v = `${year}-${pad(i + 1)}`, on = v === month; return (
              <Pressable key={m} accessibilityRole="button" onPress={() => { setMonth(v); setMonths(false); }} style={{ width: "33.33%", padding: 4 }}><View style={{ minHeight: 48, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: on ? t.primary : t.bg }}><Txt weight="600" tone={on ? t.primaryOnColor : t.ink}>{m.slice(0, 3)}</Txt></View></Pressable>); })}
          </View>
        ) : (
          <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
            {DAYS.map((d) => <View key={d} style={{ width: `${100 / 7}%`, alignItems: "center", paddingVertical: 6 }}><Txt size={12} weight="600" tone={t.muted}>{d}</Txt></View>)}
            {cells.map((iso, i) => {
              const on = iso !== "" && iso === value, off = !iso || (!!min && iso < min) || (!!max && iso > max);
              return (
                <Pressable key={iso || `e${i}`} disabled={off} accessibilityRole="button" accessibilityLabel={iso ? shortDate(iso, true) : undefined} accessibilityState={{ selected: on }} onPress={() => pick(iso)} style={{ width: `${100 / 7}%`, height: 46, alignItems: "center", justifyContent: "center" }}>
                  <View style={{ width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: on ? t.primary : "transparent", borderWidth: iso === today && !on ? 1.5 : 0, borderColor: t.primary }}>
                    <Txt size={15} weight={on || iso === today ? "700" : "500"} tone={on ? t.primaryOnColor : off ? t.chartBar : t.ink}>{iso ? String(Number(iso.slice(8))) : ""}</Txt>
                  </View>
                </Pressable>
              );
            })}
          </View>
        )}
        {optional && ok ? <Button kind="ghost" label="Clear the date" onPress={() => pick("")} /> : null}
      </SheetFrame>
    </View>
  );
}

/** A date with quick days counted from today. */
export function DateField({ label, value, onChange, quick = [0, 7, 15, 30], optional }: { label?: string; value: string; onChange: (iso: string) => void; quick?: number[]; optional?: boolean }) {
  return <DateBox label={label} value={value} onChange={onChange} optional={optional} quick={quick.map((d) => ({ iso: addDays(todayIso(), d), label: d === 0 ? "Today" : d === 1 ? "Tomorrow" : d === -1 ? "Yesterday" : d < 0 ? `${-d} days ago` : `In ${d} days` }))} />;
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


