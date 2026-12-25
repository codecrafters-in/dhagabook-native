import { useState } from "react";
import { View } from "react-native";
import type { Company } from "@dhagabook/shared";
import { useAccess } from "./access";
import { api } from "./client";
import { friendlyError } from "./errors";
import { shortDate, todayIso } from "./format";
import { useLoad } from "./hooks";
import { saveCsv } from "./save-file";
import { PERIODS, periodRange, type Period } from "./sales-filter";
import { Chips, Note, Txt, t, Button } from "./ui";
import { DateBox, Select } from "./ui-forms";

/** What the units are called on a report line: "120 m", "14 pcs". */
export function unitShort(name?: string | null, code?: string | null): string {
  const n = (name ?? "").trim().toLowerCase(), c = (code ?? "").toUpperCase();
  if (["meter", "metre", "mtr", "m"].includes(n) || c === "MTR") return "m";
  if (["kg", "kilogram"].includes(n) || c === "KG") return "kg";
  if (["piece", "pieces", "pcs", "pc"].includes(n) || c === "PCS") return "pcs";
  return n;
}
export const qtyText = (n: number, unit: string): string => `${n.toLocaleString("en-IN")}${unit ? ` ${unit}` : ""}`;
export const pct = (part: number, total: number): number => (total > 0 ? Math.round((part / total) * 100) : 0);
/** Metres and pieces are never added together: a mixed list shows one total for each unit. */
export function sumByUnit(rows: { qty: number; unit?: string; unitCode?: string }[]): string {
  const m = new Map<string, number>();
  for (const r of rows) { const u = unitShort(r.unit, r.unitCode); m.set(u, Math.round(((m.get(u) ?? 0) + r.qty) * 1000) / 1000); }
  return [...m].map(([u, v]) => qtyText(v, u)).join(" + ");
}

/** Period and book for a report. The presets follow the company's financial year, as on the web. */
export function useReportFilter({ both = true }: { both?: boolean } = {}) {
  const a = useAccess();
  const fy = useLoad(() => api.get<Company>("/company").then((c) => c.fyStartMonth || 4).catch(() => 4));
  const [per, setPer] = useState<Period>("month"), [custom, setCustom] = useState({ from: "", to: "" }), [book, setBook] = useState("gst");
  const r = periodRange(per, new Date(), fy.data ?? 4, custom), from = r.from ?? "", to = r.to ?? "", ready = fy.data !== null && !!from && !!to && from <= to;
  const books = <Books value={book} onChange={setBook} both={both} show={a.ch} />;
  const bar = (
    <View style={{ gap: 10 }}>
      <Select<Period> value={per} placeholder="Period" onChange={(v) => { if (!v) return; if (v === "custom" && !custom.from) setCustom({ from: `${todayIso().slice(0, 7)}-01`, to: todayIso() }); setPer(v); }} options={PERIODS.filter(([v]) => v !== "all").map(([value, label]) => ({ value, label }))} />
      {per === "custom" ? <View style={{ flexDirection: "row", gap: 10 }}><View style={{ flex: 1 }}><DateBox label="From" value={from} max={to} onChange={(v) => setCustom({ ...custom, from: v })} /></View><View style={{ flex: 1 }}><DateBox label="To" value={to} min={from} onChange={(v) => setCustom({ ...custom, to: v })} /></View></View>
        : <Txt size={12} tone={t.muted}>{from ? `${shortDate(from, true)} to ${shortDate(to, true)}` : ""}</Txt>}
      {books}
    </View>
  );
  return { from, to, book, ready, bar, key: `${from}|${to}|${book}|${ready}` };
}

/** GST, CH or both: only shown to a company that keeps the CH book. */
export const Books = ({ value, onChange, both, show }: { value: string; onChange: (b: string) => void; both?: boolean; show: boolean }) =>
  show ? <Chips value={value} onChange={onChange} items={[{ value: "gst", label: "GST book" }, { value: "ch", label: "CH book" }, ...(both ? [{ value: "both", label: "Both" }] : [])]} /> : null;

type Tone = "good" | "warn" | "bad" | "plain";
/** Figures two in a row, so an amount in lakhs still fits on a small phone. */
export function Stats({ items }: { items: { label: string; value: string | number; note?: string; tone?: Tone; wide?: boolean }[] }) {
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
      {items.map((i) => (
        <View key={i.label} style={{ flexGrow: 1, flexBasis: i.wide ? "100%" : "45%", backgroundColor: i.tone === "good" ? t.receive.bg : i.tone === "warn" ? t.pay.bg : i.tone === "bad" ? "#FDECEC" : t.primaryTint, borderRadius: 16, padding: 14, gap: 2 }}>
          <Txt size={12} weight="600" tone={i.tone === "good" ? t.receive.text : i.tone === "warn" ? t.pay.text : i.tone === "bad" ? t.alert : t.muted}>{i.label}</Txt>
          <Txt size={i.wide ? 24 : 18} weight="700">{i.value}</Txt>
          {i.note ? <Txt size={12} tone={t.muted}>{i.note}</Txt> : null}
        </View>
      ))}
    </View>
  );
}

/** Label left, amount right; `bold` for a total. */
export const Sum = ({ label, value, bold, tone }: { label: string; value: string; bold?: boolean; tone?: string }) => (
  <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 12, minHeight: 32, alignItems: "center", ...(bold ? { borderTopWidth: 1, borderTopColor: t.line, paddingTop: 8, marginTop: 2 } : {}) }}>
    <Txt size={14} weight={bold ? "700" : "400"} tone={bold ? t.ink : t.muted} style={{ flex: 1 }}>{label}</Txt>
    <Txt size={bold ? 16 : 14} weight={bold ? "700" : "600"} tone={tone}>{value}</Txt>
  </View>
);

/** How big a part of the total this line is. */
export const Share = ({ part }: { part: number }) => (
  <View style={{ height: 6, borderRadius: 3, backgroundColor: t.bg, overflow: "hidden" }}><View style={{ width: `${Math.max(2, Math.min(100, part))}%`, height: 6, borderRadius: 3, backgroundColor: t.primary }} /></View>
);

/** Send the figures as a file that opens in Excel (the phone's share sheet opens). */
export function CsvButton({ name, rows, label = "Send as Excel file (CSV)" }: { name: string; rows: () => (string | number | null | undefined)[][]; label?: string }) {
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const run = async () => { setBusy(true); setErr(""); try { await saveCsv(name, rows()); } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); } };
  return <View style={{ gap: 6 }}><Button kind="ghost" label={label} busy={busy} onPress={() => void run()} />{err ? <Note bad>{err}</Note> : null}</View>;
}
