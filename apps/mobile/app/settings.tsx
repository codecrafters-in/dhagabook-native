import { useLocalSearchParams } from "expo-router";
import type { Company } from "@dhagabook/shared";
import { api } from "../lib/client";
import { useLoad } from "../lib/hooks";
import { CompanySection } from "../lib/settings-company";
import { MastersSection } from "../lib/settings-masters";
import { NumberingSection } from "../lib/settings-numbering";
import { ActivitySection, MenuPartsSection, RolesSection } from "../lib/settings-more";
import { UsersSection } from "../lib/settings-users";
import { openWeb } from "../lib/web-page";
import { Async, Label, Row, Screen, go } from "../lib/ui";

const SECTIONS = [
  { id: "company", label: "Company details", sub: "Shown on every invoice and challan" },
  { id: "numbering", label: "Numbering", sub: "How your bill and challan numbers look" },
  { id: "taxes", label: "Taxes and GST rates", sub: "Rates applied on products" },
  { id: "godowns", label: "Godowns and shops", sub: "Places where you keep stock" },
  { id: "units", label: "Units", sub: "How you count and sell" },
  { id: "terms", label: "Payment terms", sub: "When customers and vendors should pay" },
  { id: "modules", label: "Menu parts", sub: "Show only what your business uses" },
  { id: "users", label: "Team", sub: "People who can sign in" },
  { id: "roles", label: "Roles and access", sub: "What each role can do" },
  { id: "activity", label: "Activity log", sub: "Who changed what, and when" },
] as const;

/** Settings. `?section=` opens one section; without it a list of sections. Same endpoints as the web settings. */
export default function Settings() {
  const { section } = useLocalSearchParams<{ section?: string }>();
  const cur = SECTIONS.find((s) => s.id === section);
  if (!cur) return <Home />;
  return (
    <Screen title={cur.label} back="/settings">
      {cur.id === "company" ? <CompanySection /> : cur.id === "numbering" ? <NumberingSection /> : cur.id === "users" ? <UsersSection /> : cur.id === "modules" ? <MenuPartsSection /> : cur.id === "roles" ? <RolesSection /> : cur.id === "activity" ? <ActivitySection /> : <MastersSection which={cur.id} />}
    </Screen>
  );
}

function Home() {
  const load = useLoad(() => api.get<Company>("/company"));
  return (
    <Screen title="Settings" back="/menu" refresh={load}>
      <Async load={load}>{(c) => (
        <>
          <Label>Business</Label>
          {SECTIONS.map((s, i) => <Row key={s.id} first={i === 0} title={s.label} sub={s.id === "company" ? [c.legalName, c.gstin, c.city].filter(Boolean).join(" · ") || s.sub : s.sub} href={`/settings?section=${s.id}`} onPress={() => go(`/settings?section=${s.id}`)} />)}
          <Row title="Logo, print look, WhatsApp and backup" sub="Opens the web app in your browser" onPress={() => openWeb("settings")} />
        </>
      )}</Async>
    </Screen>
  );
}
