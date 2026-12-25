import { useCallback, useState } from "react";
import { Pressable, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { refreshAccess, useAccess } from "../lib/access";
import { api } from "../lib/client";
import { useLoad } from "../lib/hooks";
import { initials } from "../lib/format";
import { Ico } from "../lib/icons";
import { filterMenu, menuFor, type MenuGroup } from "../lib/nav-menu";
import { useSignOut } from "../lib/signout";
import { Button, Card, Empty, Field, Row, Screen, Txt, go, t } from "../lib/ui";

/** The whole web menu on one screen: tap a part to open its pages, or type to find one. The account and team are at the end. */
export default function Menu() {
  const [q, setQ] = useState(""), [open, setOpen] = useState("");
  const a = useAccess();
  const who = useLoad(async () => { const me = await api.me(); const teams = await api.teams(); return { me, teams, team: teams.find((x) => x.id === me.teamId) }; });
  useFocusEffect(useCallback(() => { void refreshAccess(); }, []));
  const out = useSignOut(), w = q.trim().toLowerCase();
  const groups = a.ready ? filterMenu(q, menuFor(a.can, a.mods)) : [];
  return (
    <Screen title="More" refresh={who}>
      <Field value={q} onChangeText={setQ} placeholder="Search the menu" returnKeyType="search" />
      {a.ready && groups.length === 0 ? <Empty title="Nothing matches" hint="Try another word, or use Search on Home to find a bill, party or item." /> : null}
      {groups.map((g) => <Group key={g.id} g={g} open={!!w || open === g.id} onPress={() => setOpen(open === g.id ? "" : g.id)} />)}
      {!w ? (
        <Card title="Account">
          {who.data ? <Row first href="/profile" title="My profile" sub={`${who.data.me.email}${who.data.team?.role ? ` · ${who.data.team.role}` : ""}`}
            lead={<View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: t.primaryTint, alignItems: "center", justifyContent: "center" }}><Txt weight="700" tone={t.primary}>{initials(who.data.me.email.split("@")[0] ?? "")}</Txt></View>} /> : null}
          {who.data && who.data.teams.length > 1 ? <Row href="/teams" title="Switch team" sub={`Now ${who.data.team?.name ?? ""}`} /> : null}
          <Button kind="ghost" label="Sign out" onPress={out.ask} />
        </Card>
      ) : null}
      {out.sheet}
    </Screen>
  );
}

function Group({ g, open, onPress }: { g: MenuGroup; open: boolean; onPress: () => void }) {
  return (
    <View style={{ backgroundColor: t.surface, borderWidth: 1, borderColor: t.line, borderRadius: 18, overflow: "hidden" }}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={onPress} style={{ minHeight: 64, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", gap: 12 }}>
        <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: t.primaryTint, alignItems: "center", justifyContent: "center" }}><Ico n={g.icon} size={20} color={t.primary} /></View>
        <View style={{ flex: 1, gap: 1 }}>
          <Txt size={16} weight="700">{g.label}</Txt>
          {!open ? <Txt size={12} tone={t.muted} lines={1}>{g.items.map((i) => i.label).join(", ")}</Txt> : null}
        </View>
        <View style={{ transform: [{ rotate: open ? "180deg" : "0deg" }] }}><Ico n="chevron" size={18} color={t.muted} /></View>
      </Pressable>
      {open ? g.items.map((i) => (
        <Pressable key={i.label} accessibilityRole="button" onPress={() => go(i.href)} style={{ minHeight: 50, paddingLeft: 66, paddingRight: 14, flexDirection: "row", alignItems: "center", borderTopWidth: 1, borderTopColor: t.line }}>
          <Txt size={15} weight="500" style={{ flex: 1 }}>{i.label}</Txt><Ico n="next" size={16} color={t.muted} />
        </Pressable>
      )) : null}
    </View>
  );
}
