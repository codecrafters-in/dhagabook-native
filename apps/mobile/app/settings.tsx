import { useLocalSearchParams } from "expo-router";
import type { Company } from "@dhagabook/shared";
import { api } from "../lib/client";
import { useLoad } from "../lib/hooks";
import { CompanySection } from "../lib/settings-company";
import { MastersSection } from "../lib/settings-masters";
import { NumberingSection } from "../lib/settings-numbering";
import { UsersSection } from "../lib/settings-users";
import { Async, Label, Note, Row, Screen, go } from "../lib/ui";

const SECTIONS = [
  { id: "company", label: "Company details", sub: "Shown on every invoice and challan" },
  { id: "numbering", label: "Numbering", sub: "How your bill and challan numbers look" },
  { id: "taxes", label: "Taxes and GST rates", sub: "Rates applied on products" },
  { id: "godowns", label: "Godowns and shops", sub: "Places where you keep stock" },
  { id: "units", label: "Units", sub: "How you count and sell" },
  { id: "terms", label: "Payment terms", sub: "When customers and vendors should pay" },
  { id: "users", label: "Team", sub: "People who can sign in, and what each role can do" },
] as const;

/** Settings. `?section=` opens one section; without it a list of sections. Same endpoints as the web settings. */
export default function Settings() {
  const { section } = useLocalSearchParams<{ section?: string }>();
  const cur = SECTIONS.find((s) => s.id === section);
  if (!cur) return <Home />;
  return (
    <Screen title={cur.label} back="/settings">
      {cur.id === "company" ? <CompanySection /> : cur.id === "numbering" ? <NumberingSection /> : cur.id === "users" ? <UsersSection /> : <MastersSection which={cur.id} />}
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
          <Note>Logo and print look, categories and options, WhatsApp, e-invoice and backup are set on the web app.</Note>
        </>
      )}</Async>
    </Screen>
  );
}
