import type { ReactNode } from "react";
import { Image, Pressable, ScrollView, View } from "react-native";
import { SLOTS } from "./product-logic";
import type { Picked } from "./product-photos";
import { Ico, type IconName } from "./icons";
import { Txt, t } from "./ui";

const Round = ({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) => (
  <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
    style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: t.primary, borderWidth: 3, borderColor: t.surface, alignItems: "center", justifyContent: "center" }}>
    <Ico n={icon} size={24} color={t.primaryOnColor} />
  </Pressable>
);

/** The photo at the top of a new product, edge to edge, with camera and gallery buttons on its lower edge. The first photo is the main one. */
export function PhotoHero({ photos, onChange, onAdd }: { photos: Picked[]; onChange: (p: Picked[]) => void; onAdd: (from: "camera" | "gallery") => void }) {
  const main = photos[0], room = photos.length < SLOTS.length;
  return (
    <View style={{ marginHorizontal: -16, marginTop: -4 }}>
      <Pressable accessibilityRole="button" accessibilityLabel={main ? "Main photo" : "Take a photo"} disabled={!!main} onPress={() => onAdd("camera")}
        style={{ height: 240, backgroundColor: t.primaryTint, alignItems: "center", justifyContent: "center", gap: 6 }}>
        {main ? <Image source={{ uri: main.uri }} style={{ width: "100%", height: "100%" }} resizeMode="cover" accessibilityIgnoresInvertColors />
          : <><Ico n="image" size={64} color="#8DBBAA" /><Txt size={15} weight="600" tone={t.muted}>Add a photo</Txt></>}
      </Pressable>
      {room ? <View style={{ position: "absolute", right: 16, top: 212, flexDirection: "row", gap: 10, zIndex: 2 }}>
        <Round icon="image" label="Choose from gallery" onPress={() => onAdd("gallery")} />
        <Round icon="camera" label="Take photo" onPress={() => onAdd("camera")} />
      </View> : null}
      <View style={{ minHeight: room ? 34 : 0 }} />
      {photos.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingHorizontal: 16, paddingTop: 8 }}>
          {photos.map((p, i) => (
            <View key={p.uri} style={{ width: 72, gap: 4, alignItems: "center" }}>
              <Pressable accessibilityRole="button" accessibilityLabel={i ? `Make photo ${i + 1} the main one` : "Main photo"} onPress={() => onChange([p, ...photos.filter((x) => x !== p)])}>
                <Image source={{ uri: p.uri }} style={{ width: 72, height: 72, borderRadius: 14, borderWidth: 2, borderColor: i ? t.line : t.primary }} />
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel={`Remove photo ${i + 1}`} hitSlop={8} onPress={() => onChange(photos.filter((x) => x !== p))}
                style={{ position: "absolute", top: -6, right: -6, width: 26, height: 26, borderRadius: 13, backgroundColor: t.surface, borderWidth: 1, borderColor: t.line, alignItems: "center", justifyContent: "center" }}><Ico n="close" size={14} color={t.ink} /></Pressable>
              <Txt size={11} weight="600" tone={i ? t.muted : t.primary}>{i ? "Set main" : "Main"}</Txt>
            </View>
          ))}
        </ScrollView>
      ) : null}
    </View>
  );
}

/** One optional part of the form: a single line saying what is set, which opens in place. */
export function FormRow({ icon, title, value, warn, first, open, onToggle, children }: { icon: IconName; title: string; value: string; warn?: boolean; first?: boolean; open: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <View style={{ borderTopWidth: first ? 0 : 1, borderTopColor: t.line }}>
      <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityState={{ expanded: open }} onPress={onToggle} style={{ minHeight: 62, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 8 }}>
        <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: t.primaryTint, alignItems: "center", justifyContent: "center" }}><Ico n={icon} size={19} color={t.primary} /></View>
        <View style={{ flex: 1, gap: 1 }}><Txt size={15} weight="600">{title}</Txt><Txt size={12} lines={1} tone={warn ? t.pay.text : t.muted}>{value}</Txt></View>
        <View style={{ transform: [{ rotate: open ? "180deg" : "0deg" }] }}><Ico n="chevron" size={18} color={t.muted} /></View>
      </Pressable>
      {open ? <View style={{ paddingHorizontal: 14, paddingTop: 4, paddingBottom: 16, gap: 12 }}>{children}</View> : null}
    </View>
  );
}
