import { useEffect, useRef, useState } from "react";
import { Animated, BackHandler, Platform, Pressable, ScrollView, View, useWindowDimensions } from "react-native";
import { usePathname } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { refreshAccess, useAccess } from "./access";
import { PersonPhoto } from "./avatar";
import { api } from "./client";
import { setDrawer, useDrawer } from "./drawer-state";
import { useLoad } from "./hooks";
import { Ico, type IconName } from "./icons";
import { menuFor, type MenuGroup } from "./nav-menu";
import { useQuietSwitch } from "./quiet-switch";
import { useSignOut } from "./signout";
import { Txt, go, t } from "./ui";

const shut = () => setDrawer(false);
const open = (href: string) => { shut(); go(href); };
const white = t.primaryOnColor;

/** The side menu: it slides in from the left, with who is signed in on top and every part of the app under it. */
export function Drawer() {
  const on = useDrawer(), [shown, setShown] = useState(false), x = useRef(new Animated.Value(0)).current;
  const width = Math.min(320, Math.round(useWindowDimensions().width * 0.82));
  useEffect(() => {
    if (on) setShown(true);
    const a = Animated.timing(x, { toValue: on ? 1 : 0, duration: 220, useNativeDriver: Platform.OS !== "web" });
    a.start(({ finished }) => { if (finished && !on) setShown(false); });
    if (!on) return;
    const back = BackHandler.addEventListener("hardwareBackPress", () => { shut(); return true; });
    return () => back.remove();
  }, [on, x]);
  if (!shown) return null;
  return (
    <View accessibilityViewIsModal pointerEvents={on ? "auto" : "none"} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, zIndex: 50 }}>
      <Animated.View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.45)", opacity: x }}><Pressable accessibilityLabel="Close menu" onPress={shut} style={{ flex: 1 }} /></Animated.View>
      <Animated.View style={{ width, flex: 1, backgroundColor: t.surface, borderTopRightRadius: 20, borderBottomRightRadius: 20, overflow: "hidden", transform: [{ translateX: x.interpolate({ inputRange: [0, 1], outputRange: [-width, 0] }) }] }}><Inside /></Animated.View>
    </View>
  );
}

function Inside() {
  const a = useAccess(), path = usePathname(), safe = useSafeAreaInsets(), out = useSignOut(shut), quiet = useQuietSwitch(shut);
  const who = useLoad(async () => { const [me, teams] = await Promise.all([api.me(), api.teams()]); return { me, teams }; });
  useEffect(() => { void refreshAccess(); }, []);
  const worker = a.role === "employee", all = a.ready && !worker ? menuFor(a.can, a.mods) : [];
  const here = (href: string) => href === path;
  const [picked, setPicked] = useState<string | null>(null);
  const openId = picked ?? all.find((g) => g.items.some((i) => here(i.href)))?.id ?? "";
  const me = who.data?.me, name = me?.name || me?.email.split("@")[0] || "", role = a.roleName;
  return (
    <>
      <View style={{ backgroundColor: t.primary, paddingTop: safe.top + 16 }}>
        <Pressable accessibilityRole="button" accessibilityLabel="My profile" onPress={() => open("/profile")} onLongPress={quiet.hold} delayLongPress={2000} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingBottom: 16 }}>
          <View style={{ padding: 2, borderRadius: 32, borderWidth: 2, borderColor: "rgba(255,255,255,0.45)" }}><PersonPhoto name={name} uri={me?.avatar} size={52} /></View>
          <View style={{ flex: 1, gap: 1 }}>
            <Txt size={17} weight="700" tone={white} lines={1} style={{ paddingRight: 32 }}>{name || " "}</Txt>
            <Txt size={13} weight="600" tone={white} lines={1}>{[role, a.teamName].filter(Boolean).join(" · ") || " "}</Txt>
            <Txt size={12} tone={white} lines={1}>{me?.phone || me?.email || " "}</Txt>
          </View>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Close menu" onPress={shut} style={{ position: "absolute", top: safe.top + 4, right: 4, width: 44, height: 44, alignItems: "center", justifyContent: "center" }}><Ico n="close" size={18} color={white} /></Pressable>
      </View>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingVertical: 10 }} keyboardShouldPersistTaps="handled">
        {worker ? <Line icon="staff" label="My attendance" on={here("/my-attendance")} onPress={() => open("/my-attendance")} /> : (
          <>
            <Line icon="home" label="Home" on={here("/home")} onPress={() => open("/home")} />
            {a.punches ? <Line icon="staff" label="My attendance" on={here("/my-attendance")} onPress={() => open("/my-attendance")} /> : null}
            {all.map((g) => g.href ? <View key={g.id} style={{ borderTopWidth: 1, borderTopColor: t.line, marginTop: 6, paddingTop: 6 }}><Line icon={g.icon} label={g.label} on={here(g.href)} onPress={() => open(g.href!)} /></View> : <Group key={g.id} g={g} open={openId === g.id} here={here} onPress={() => setPicked(openId === g.id ? "" : g.id)} />)}
          </>
        )}
      </ScrollView>
      <View style={{ borderTopWidth: 1, borderTopColor: t.line, paddingTop: 6, paddingBottom: Math.max(safe.bottom, 8) }}>
        {(who.data?.teams.length ?? 0) > 1 ? <Line icon="users" label="Switch team" onPress={() => open("/teams")} /> : null}
        <Line icon="logout" label="Sign out" onPress={out.ask} />
      </View>
      {out.sheet}
      {quiet.sheet}
    </>
  );
}

function Line({ icon, label, on, expanded, onPress }: { icon: IconName; label: string; on?: boolean; /** Set on a group: shows the arrow. */ expanded?: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: on, expanded }} onPress={onPress} style={{ minHeight: 46, marginHorizontal: 8, paddingHorizontal: 12, borderRadius: 12, flexDirection: "row", alignItems: "center", gap: 14, backgroundColor: on ? t.primaryTint : "transparent" }}>
      <Ico n={icon} size={19} color={on || expanded ? t.primary : t.muted} />
      <Txt size={15} weight={on || expanded ? "700" : "500"} tone={on || expanded ? t.primary : t.ink} style={{ flex: 1 }}>{label}</Txt>
      {expanded === undefined ? null : <View style={{ transform: [{ rotate: expanded ? "180deg" : "0deg" }] }}><Ico n="chevron" size={16} color={t.muted} /></View>}
    </Pressable>
  );
}

function Group({ g, open: isOpen, here, onPress }: { g: MenuGroup; open: boolean; here: (href: string) => boolean; onPress: () => void }) {
  return (
    <View>
      <Line icon={g.icon} label={g.label} expanded={isOpen} onPress={onPress} />
      {isOpen ? <View style={{ marginLeft: 29, marginRight: 8, borderLeftWidth: 1, borderLeftColor: t.line, marginBottom: 6 }}>{g.items.map((i) => {
        const on = here(i.href);
        return <Pressable key={i.label} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => open(i.href)} style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 14, marginLeft: 8, borderRadius: 12, backgroundColor: on ? t.primaryTint : "transparent" }}><Txt size={14} weight={on ? "700" : "500"} tone={on ? t.primary : t.ink}>{i.label}</Txt></Pressable>;
      })}</View> : null}
    </View>
  );
}
