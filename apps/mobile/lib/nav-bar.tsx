import { useState } from "react";
import { Modal, Pressable, ScrollView, Text, View } from "react-native";
import { router, usePathname, type Href } from "expo-router";
import { color, radius } from "@dhagabook/ui";
import { Ico, type IconName } from "./icons";
import type { Module } from "@dhagabook/shared";
import { useAccess } from "./access";
import { newFor, tabFor, type TabId } from "./nav-menu";

const TABS: { id: TabId; label: string; href: string; icon: IconName; mod?: Module }[] = [
  { id: "home", label: "Home", href: "/home", icon: "home" },
  { id: "sell", label: "Sell", href: "/invoices", icon: "receipt", mod: "sales" },
  { id: "stock", label: "Stock", href: "/catalog", icon: "box", mod: "products" },
  { id: "parties", label: "Parties", href: "/parties", icon: "users", mod: "parties" },
];

/** The same bottom bar on every signed-in screen: Home, Sell, + in the exact middle, Stock, Parties. Everything else is in the side menu. */
export function TabBar({ tab }: { tab?: TabId }) {
  const path = usePathname();
  const cur = tab ?? tabFor(path);
  const [open, setOpen] = useState(false);
  const me = useAccess(), tabs = TABS.filter((x) => !x.mod || !me.ready || me.can(x.mod, "view"));
  if (!cur || me.role === "employee" || (!me.ready && path === "/my-attendance")) return null;
  // The + stays in the middle also for a role that sees fewer tabs.
  const half = Math.ceil(tabs.length / 2), left = tabs.slice(0, half), right = tabs.slice(half);
  const item = (x: (typeof TABS)[number]) => {
    const on = x.id === cur;
    return (
      <Pressable key={x.id} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={x.label} style={{ flex: 1, alignItems: "center", gap: 3, minHeight: 52, justifyContent: "center" }}
        onPress={() => { if (path !== x.href) router.replace(x.href as Href); }}>
        <View style={{ width: 52, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: on ? color.primaryTint : "transparent" }}><Ico n={x.icon} size={20} color={on ? color.primary : color.textMuted} /></View>
        <Text style={{ fontSize: 11, fontWeight: on ? "700" : "500", color: on ? color.primary : color.textMuted }}>{x.label}</Text>
      </Pressable>
    );
  };
  return (
    <>
      <View style={{ flexDirection: "row", alignItems: "center", backgroundColor: color.surface, borderTopWidth: 1, borderTopColor: color.border, paddingTop: 6, paddingBottom: 10, paddingHorizontal: 4 }}>
        {left.map(item)}
        <Pressable accessibilityRole="button" accessibilityLabel="New: create a bill, party, payment and more" onPress={() => setOpen(true)} style={{ flex: 1, alignItems: "center", justifyContent: "center", minHeight: 52 }}>
          <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: color.primary, alignItems: "center", justifyContent: "center" }}><Ico n="plus" size={24} color={color.primaryOnColor} stroke={2.2} /></View>
        </Pressable>
        {right.map(item)}
        {right.length < left.length ? <View style={{ flex: 1 }} /> : null}
      </View>
      <QuickCreate visible={open} onClose={() => setOpen(false)} />
    </>
  );
}

/** The mobile "New" menu: the same list as web's New button, in a sheet, one tap to start anything. */
export function QuickCreate({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const me = useAccess(), groups = newFor(me.can, me.mods);
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: "flex-end" }}>
        <Pressable accessibilityLabel="Close" onPress={onClose} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.35)" }} />
        <View style={{ backgroundColor: color.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingTop: 14, paddingBottom: 24, maxHeight: "86%", maxWidth: 520, width: "100%", alignSelf: "center" }}>
          <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 18, paddingBottom: 6 }}>
            <Text style={{ flex: 1, fontSize: 18, fontWeight: "700", color: color.text }}>Create new</Text>
            <Pressable accessibilityLabel="Close" onPress={onClose} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}><Ico n="close" size={22} color={color.text} /></Pressable>
          </View>
          <ScrollView contentContainerStyle={{ paddingHorizontal: 18, gap: 14 }}>
            {groups.map((g) => (
              <View key={g.title} style={{ gap: 8 }}>
                <Text style={{ fontSize: 13, fontWeight: "600", color: color.textMuted }}>{g.title}</Text>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                  {g.items.map((i) => (
                    <Pressable key={i.label} accessibilityRole="button" onPress={() => { onClose(); router.push(i.href as Href); }}
                      style={{ width: "48.5%", minHeight: 52, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, borderRadius: radius.lg, borderWidth: 1, borderColor: color.border, backgroundColor: color.surface }}>
                      <View style={{ width: 32, height: 32, borderRadius: 10, backgroundColor: color.primaryTint, alignItems: "center", justifyContent: "center" }}><Ico n={i.icon} size={18} color={color.primary} /></View>
                      <Text style={{ flex: 1, fontSize: 14, fontWeight: "600", color: color.text }} numberOfLines={2}>{i.label}</Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            ))}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
