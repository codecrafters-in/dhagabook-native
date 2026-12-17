import { useState } from "react";
import { Pressable, View } from "react-native";
import { api } from "../lib/client";
import { useLoad } from "../lib/hooks";
import { initials } from "../lib/format";
import { Ico } from "../lib/icons";
import { filterMenu } from "../lib/nav-menu";
import { useSignOut } from "../lib/signout";
import { Button, Empty, Field, Label, Screen, Txt, go, t } from "../lib/ui";

/** Everything the web menu has (except Reports), grouped, with a search at the top, then the account and team. */
export default function Menu() {
  const [q, setQ] = useState("");
  const who = useLoad(async () => { const me = await api.me(); const teams = await api.teams(); return { me, teams, team: teams.find((x) => x.id === me.teamId) }; });
  const out = useSignOut();
  const groups = filterMenu(q);
  const searching = q.trim() !== "";
  return (
    <Screen title="More" refresh={who}>
      <Field value={q} onChangeText={setQ} placeholder="Search the menu: invoices, debit notes, payroll" returnKeyType="search" />
      {groups.length === 0 ? <Empty title="Nothing matches" hint="Try another word, or use Search on Home to find a bill, party or item." /> : groups.map((g) => (
        <View key={g.id} style={{ gap: 8 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><Ico n={g.icon} size={16} color={t.muted} /><Label>{g.label}</Label></View>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {g.items.map((i) => (
              <Pressable key={i.label} accessibilityRole="button" onPress={() => go(i.href)} style={{ width: "48.5%", minHeight: 48, justifyContent: "center", paddingHorizontal: 12, borderRadius: 14, borderWidth: 1, borderColor: t.line, backgroundColor: t.surface }}>
                <Txt size={14} weight="600">{i.label}</Txt>
              </Pressable>
            ))}
          </View>
        </View>
      ))}
      {!searching || "account".includes(q.trim().toLowerCase()) || "sign out".includes(q.trim().toLowerCase()) || "team".includes(q.trim().toLowerCase()) ? (
        <View style={{ gap: 8 }}>
          <Label>Account</Label>
          {who.data ? (
            <Pressable accessibilityRole="button" onPress={() => go("/profile")} style={{ minHeight: 64, flexDirection: "row", alignItems: "center", gap: 12, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: t.line, backgroundColor: t.surface }}>
              <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: t.primaryTint, alignItems: "center", justifyContent: "center" }}><Txt weight="700" tone={t.primary}>{initials(who.data.me.email.split("@")[0] ?? "")}</Txt></View>
              <View style={{ flex: 1 }}><Txt size={15} weight="600">My profile</Txt><Txt size={12} tone={t.muted}>{who.data.me.email} · {who.data.team?.name ?? "Team"}{who.data.team?.role ? ` · ${who.data.team.role}` : ""}</Txt></View>
              <Ico n="next" size={18} color={t.muted} />
            </Pressable>
          ) : null}
          {who.data && who.data.teams.length > 1 ? <Button kind="ghost" label={`Switch team (now ${who.data.team?.name ?? ""})`} onPress={() => go("/teams")} /> : null}
          <Button kind="ghost" label="Sign out" onPress={out.ask} />
        </View>
      ) : null}
      {out.sheet}
    </Screen>
  );
}
