import { View } from "react-native";
import { router } from "expo-router";
import type { Company } from "@dhagabook/shared";
import { api } from "../lib/client";
import { useLoad } from "../lib/hooks";
import { initials } from "../lib/format";
import { Async, Button, Card, Note, Row, Screen, Txt, t } from "../lib/ui";

export default function Profile() {
  const load = useLoad(async () => {
    const [me, teams, company] = await Promise.all([api.me(), api.teams(), api.get<Company>("/company")]);
    return { me, team: teams.find((x) => x.id === me.teamId), company };
  });
  return (
    <Screen title="My profile" back="/menu">
      <Async load={load}>{({ me, team, company }) => (
        <>
          <View style={{ alignItems: "center", gap: 6 }}>
            <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: t.primaryTint, alignItems: "center", justifyContent: "center" }}><Txt size={24} weight="700" tone={t.primary}>{initials(me.email.split("@")[0] ?? "")}</Txt></View>
            <Txt size={18} weight="700">{me.email}</Txt>
            <Txt tone={t.muted}>{team?.role ?? "Member"} · {company.tradeName || company.legalName || team?.name}</Txt>
          </View>
          <Card>
            <Row first title="Email" right={me.email} />
            <Row title="Language" right="English" />
          </Card>
          <Note>OTP on a new device is always on.</Note>
          <Button kind="ghost" label="Sign out" onPress={() => void api.logout().then(() => router.replace("/login"))} />
        </>
      )}</Async>
    </Screen>
  );
}
