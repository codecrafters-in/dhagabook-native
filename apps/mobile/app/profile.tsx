import { View } from "react-native";
import type { Company } from "@dhagabook/shared";
import { api } from "../lib/client";
import { useLoad } from "../lib/hooks";
import { initials } from "../lib/format";
import { useSignOut } from "../lib/signout";
import { Async, Button, Card, Note, Row, Screen, Txt, go, t } from "../lib/ui";

export default function Profile() {
  const load = useLoad(async () => {
    const [me, teams, company] = await Promise.all([api.me(), api.teams(), api.get<Company>("/company")]);
    return { me, teams, team: teams.find((x) => x.id === me.teamId), company };
  });
  const out = useSignOut();
  return (
    <Screen title="My profile" back="/menu" refresh={load}>
      <Async load={load}>{({ me, teams, team, company }) => (
        <>
          <View style={{ alignItems: "center", gap: 6 }}>
            <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: t.primaryTint, alignItems: "center", justifyContent: "center" }}><Txt size={24} weight="700" tone={t.primary}>{initials(me.email.split("@")[0] ?? "")}</Txt></View>
            <Txt size={18} weight="700">{me.email}</Txt>
            <Txt tone={t.muted}>{team?.role ?? "Member"} · {company.tradeName || company.legalName || team?.name}</Txt>
          </View>
          <Card title="Team">
            <Row first title={team?.name ?? "Current team"} sub={team?.role} right="Current" />
            {teams.length > 1 ? <Row title="Switch team" sub={`${teams.length} teams`} href="/teams" /> : null}
            <Row title="Team members and roles" sub="Settings" onPress={() => go("/settings?section=users")} href="/settings?section=users" />
          </Card>
          <Card>
            <Row first title="Email" right={me.email} />
            <Row title="Language" right="English" />
          </Card>
          <Note>A code is asked on every new device.</Note>
          <Button label="Sign out" onPress={out.ask} />
          {out.sheet}
        </>
      )}</Async>
    </Screen>
  );
}
