import type { ReactNode } from "react";
import { Pressable, View } from "react-native";
import { initials } from "./format";
import { Ico, type IconName } from "./icons";
import { Txt, t } from "./ui";

export interface Figure { label: string; value: string; note?: string; tone?: string }
export interface QuickAction { label: string; /** What it does in full, for screen readers. */ hint: string; icon: IconName; onPress: () => void; disabled?: boolean }

/** The round letters that stand for a party. */
export const Initials = ({ name, size = 40 }: { name: string; size?: number }) => (
  <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: t.primaryTint, alignItems: "center", justifyContent: "center" }}><Txt size={size > 44 ? 17 : 14} weight="700" tone={t.primary}>{initials(name)}</Txt></View>
);

/** The top of a party's page in one card: who it is, the figure that matters most, the others smaller, and what can be done. */
export function PartyHead({ name, sub, badge, figures: [main, ...rest], actions }: { name: string; sub: string; badge?: ReactNode; figures: Figure[]; actions: QuickAction[] }) {
  const line = { borderTopWidth: 1, borderTopColor: t.line };
  return (
    <View style={{ backgroundColor: t.surface, borderWidth: 1, borderColor: t.line, borderRadius: 20, overflow: "hidden" }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 14 }}>
        <Initials name={name} size={48} />
        <View style={{ flex: 1, gap: 2 }}><Txt size={18} weight="700">{name}</Txt><Txt size={13} tone={t.muted}>{sub}</Txt></View>
        {badge}
      </View>
      {main ? <View style={{ ...line, paddingHorizontal: 14, paddingVertical: 12, gap: 2 }}>
        <Txt size={13} weight="600" tone={t.muted}>{main.label}</Txt>
        <View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 10 }}><Txt size={26} weight="700" tone={main.tone} lines={1} style={{ flexShrink: 1 }}>{main.value}</Txt>{main.note ? <Txt size={12} tone={t.muted}>{main.note}</Txt> : null}</View>
      </View> : null}
      {rest.length ? <View style={{ ...line, flexDirection: "row", flexWrap: "wrap", padding: 14, rowGap: 12, columnGap: 12 }}>
        {rest.map((f) => <View key={f.label} style={{ flexGrow: 1, flexBasis: "45%", gap: 1 }}><Txt size={12} weight="600" tone={t.muted}>{f.label}</Txt><Txt size={15} weight="700" tone={f.tone} lines={1}>{f.value}</Txt>{f.note ? <Txt size={12} tone={t.muted} lines={1}>{f.note}</Txt> : null}</View>)}
      </View> : null}
      {actions.length ? <View style={{ ...line, flexDirection: "row", flexWrap: "wrap", paddingVertical: 10, paddingHorizontal: 6, rowGap: 6 }}>
        {actions.map((a) => (
          <Pressable key={a.label} accessibilityRole="button" accessibilityLabel={a.hint} accessibilityState={{ disabled: !!a.disabled }} disabled={a.disabled} onPress={a.onPress}
            style={{ flexGrow: 1, flexBasis: actions.length > 4 ? "30%" : 0, alignItems: "center", gap: 5, paddingVertical: 4, opacity: a.disabled ? 0.4 : 1 }}>
            <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: t.primaryTint, alignItems: "center", justifyContent: "center" }}><Ico n={a.icon} size={20} color={t.primary} /></View>
            <Txt size={12} weight="600" lines={1}>{a.label}</Txt>
          </Pressable>
        ))}
      </View> : null}
    </View>
  );
}
