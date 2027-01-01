import type { ReactElement } from "react";
import { Image, Pressable, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import type { Company, Prefs } from "@dhagabook/shared";
import { useAccess } from "../lib/access";
import { api } from "../lib/client";
import { useLoad } from "../lib/hooks";
import { BackupSection, BrandingSection, WhatsappSection } from "../lib/settings-app";
import { CompanySection } from "../lib/settings-company";
import { MastersSection } from "../lib/settings-masters";
import { ActivitySection, MenuPartsSection } from "../lib/settings-more";
import { PlacesSection } from "../lib/settings-places";
import { RolesSection } from "../lib/settings-roles";
import { SET_GROUPS, settingsFor, type SectionId } from "../lib/settings-nav";
import { NumberingSection } from "../lib/settings-numbering";
import { UsersSection } from "../lib/settings-users";
import type { IconName } from "../lib/icons";
import { Card, Empty, Ico, Row, Screen, Txt, go, t } from "../lib/ui";

const PAGES: Record<Exclude<SectionId, "activity" | "roles" | "places">, () => ReactElement> = {
  company: () => <CompanySection />, branding: () => <BrandingSection />, numbering: () => <NumberingSection />, taxes: () => <MastersSection which="taxes" />, terms: () => <MastersSection which="terms" />,
  godowns: () => <MastersSection which="godowns" />, units: () => <MastersSection which="units" />, users: () => <UsersSection />,
  modules: () => <MenuPartsSection />, whatsapp: () => <WhatsappSection />, backup: () => <BackupSection />,
};

/** Settings. Without `?section=` the list of all of them; each opens as its own page. */
export default function Settings() {
  const { section } = useLocalSearchParams<{ section?: string }>(), cur = SET_GROUPS.flatMap((g) => [...g.items]).find((s) => s.id === section);
  if (cur?.id === "activity") return <ActivitySection title={cur.label} />;
  if (cur?.id === "roles") return <RolesSection title={cur.label} />;
  if (cur?.id === "places") return <PlacesSection title={cur.label} />;
  return cur ? <Screen key={cur.id} title={cur.label} back="/settings">{PAGES[cur.id]()}</Screen> : <Home />;
}

const Lead = ({ n, bad }: { n: IconName; bad?: boolean }) => (
  <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: t.primaryTint, alignItems: "center", justifyContent: "center" }}><Ico n={n} size={20} color={bad ? t.alert : t.primary} /></View>
);

function Home() {
  const a = useAccess(), see = a.can("settings", "view"), groups = settingsFor(a.can);
  const load = useLoad(() => (see ? Promise.all([api.get<Company>("/company"), api.get<Prefs["branding"]>("/prefs/branding").catch(() => null)]).then(([c, b]) => ({ c, logo: b?.logo ?? null })) : Promise.resolve(null)), [see]);
  const c = load.data?.c, logo = load.data?.logo;
  return (
    <Screen title="Settings" refresh={load}>
      {see ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Company details" onPress={() => go("/settings?section=company")} style={{ backgroundColor: t.primary, borderRadius: 18, padding: 16, flexDirection: "row", alignItems: "center", gap: 14 }}>
          <View style={{ width: 56, height: 56, borderRadius: 16, backgroundColor: t.surface, alignItems: "center", justifyContent: "center", overflow: "hidden" }}>{logo ? <Image accessibilityLabel="Your logo" source={{ uri: logo }} style={{ width: 48, height: 48 }} resizeMode="contain" /> : <Ico n="store" size={26} color={t.primary} />}</View>
          <View style={{ flex: 1, gap: 2 }}>
            <Txt size={17} weight="700" tone={t.primaryOnColor} lines={2}>{c?.tradeName || c?.legalName || a.teamName || " "}</Txt>
            <Txt size={13} tone={t.primaryOnColor}>{c ? [c.gstin || "GSTIN not added", c.city].filter(Boolean).join(" · ") : " "}</Txt>
          </View>
          <Ico n="next" size={20} color={t.primaryOnColor} />
        </Pressable>
      ) : null}
      {a.ready && groups.length === 0 ? <Empty title="Nothing to set here" hint="Your owner or manager looks after the settings." /> : groups.map((g) => (
        <Card key={g.title} title={g.title}>
          {g.items.map((s, i) => <Row key={s.id} first={i === 0} title={s.label} sub={s.sub} href={`/settings?section=${s.id}`}
            lead={<Lead n={s.icon} />} />)}
        </Card>
      ))}
      <Card title="Account">
        <Row first title="My account" sub="Your name, phone and photo" href="/profile" lead={<Lead n="user" />} />
        <Row title="Delete my account" sub="Removes your account and your data for good" href="/delete-account" lead={<Lead n="trash" bad />} />
      </Card>
    </Screen>
  );
}
