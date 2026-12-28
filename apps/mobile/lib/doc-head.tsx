import { type ReactNode } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import type { IconName } from "./icons";
import { Badge, Ico, Txt, go, t } from "./ui";
import { CopyNumber } from "./ui-sales";

/** The top of every paper (bill, order, return, payment): who and how much on one line, number, date and state under it. */
export function DocHead({ partyId, party, number, date, total, chip, children }: {
  partyId: string; party: string; number: string; date: string; total: string;
  chip?: { label: string; tone?: "muted" | "good" | "warn" | "bad" } | null; children?: ReactNode;
}) {
  return (
    <View style={{ backgroundColor: t.surface, borderWidth: 1, borderColor: t.line, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 12, gap: 8 }}>
      <View style={{ gap: 4 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <Pressable accessibilityRole="link" accessibilityLabel={`Open ${party}`} hitSlop={8} onPress={() => go(`/party/${partyId}`)} style={{ flex: 1 }}><Txt size={16} weight="700" lines={2}>{party}</Txt></Pressable>
          <Txt size={18} weight="700">{total}</Txt>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <View style={{ flex: 1, flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 8 }}>
            {number ? <CopyNumber text={number} /> : <Txt size={13} tone={t.muted}>Draft</Txt>}
            <Txt size={13} tone={t.muted}>{date}</Txt>
          </View>
          {chip ? <Badge label={chip.label} tone={chip.tone} /> : null}
        </View>
      </View>
      {children}
    </View>
  );
}

/** Two or three figures side by side under the head: received and balance. */
export const HeadFigures = ({ items }: { items: { label: string; value: string; tone?: string }[] }) => (
  <View style={{ flexDirection: "row", gap: 12, borderTopWidth: 1, borderTopColor: t.line, paddingTop: 8 }}>
    {items.map((x) => <View key={x.label} style={{ flex: 1 }}><Txt size={12} tone={t.muted}>{x.label}</Txt><Txt size={14} weight="600" tone={x.tone}>{x.value}</Txt></View>)}
  </View>
);

export interface IconAction { icon: IconName; label: string; onPress: () => void; busy?: boolean }
/** What you can do with this paper: one slim bar, an icon over one short word each. */
export function IconActions({ items }: { items: (IconAction | null | false | undefined)[] }) {
  const list = items.filter((x): x is IconAction => !!x);
  if (!list.length) return null;
  return (
    <View style={{ flexDirection: "row", backgroundColor: t.surface, borderWidth: 1, borderColor: t.line, borderRadius: 16, paddingVertical: 4 }}>
      {list.map((x, i) => (
        <Pressable key={x.label} accessibilityRole="button" accessibilityLabel={x.label} disabled={x.busy} onPress={x.onPress}
          style={({ pressed }) => ({ flex: 1, minHeight: 52, alignItems: "center", justifyContent: "center", gap: 4, borderLeftWidth: i ? 1 : 0, borderLeftColor: t.line, opacity: pressed ? 0.5 : 1 })}>
          {x.busy ? <ActivityIndicator size="small" color={t.primary} /> : <Ico n={x.icon} size={18} color={t.primary} />}
          <Txt size={12} weight="600" lines={1}>{x.label}</Txt>
        </Pressable>
      ))}
    </View>
  );
}
