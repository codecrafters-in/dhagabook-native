import { Pressable, View } from "react-native";
import { Ico } from "./icons";
import { addMonths, monthName } from "./staff-logic";
import { Txt, t } from "./ui";

/** Previous / next month with the month name between (like web's month picker). */
export function MonthStepper({ month, onChange, max }: { month: string; onChange: (m: string) => void; max?: string }) {
  const btn = { width: 44, height: 44, alignItems: "center", justifyContent: "center" } as const;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: t.surface, borderWidth: 1, borderColor: t.line, borderRadius: 14 }}>
      <Pressable accessibilityLabel="Previous month" style={btn} onPress={() => onChange(addMonths(month, -1))}><Ico n="back" size={20} color={t.ink} /></Pressable>
      <Txt size={15} weight="700">{monthName(month)}</Txt>
      <Pressable accessibilityLabel="Next month" disabled={!!max && month >= max} style={[btn, { opacity: max && month >= max ? 0.3 : 1 }]} onPress={() => onChange(addMonths(month, 1))}><Ico n="next" size={20} color={t.ink} /></Pressable>
    </View>
  );
}

/** Two or three figures side by side (web's KPI cards). */
export function Kpis({ items }: { items: { label: string; value: string; note?: string; tone?: "good" | "warn" }[] }) {
  return (
    <View style={{ flexDirection: "row", gap: 10 }}>
      {items.map((i) => (
        <View key={i.label} style={{ flex: 1, backgroundColor: i.tone === "good" ? t.receive.bg : i.tone === "warn" ? t.pay.bg : t.primaryTint, borderRadius: 16, padding: 12, gap: 2 }}>
          <Txt size={12} weight="600" tone={i.tone === "good" ? t.receive.text : i.tone === "warn" ? t.pay.text : t.muted}>{i.label}</Txt>
          <Txt size={18} weight="700">{i.value}</Txt>
          {i.note ? <Txt size={11} tone={t.muted}>{i.note}</Txt> : null}
        </View>
      ))}
    </View>
  );
}

/** A label and value on one line (profile details). */
export const Line = ({ label, value }: { label: string; value: string }) => (
  <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 12, minHeight: 36, alignItems: "center" }}>
    <Txt size={13} tone={t.muted}>{label}</Txt><Txt size={14} weight="600" style={{ flexShrink: 1, textAlign: "right" }}>{value || "-"}</Txt>
  </View>
);
