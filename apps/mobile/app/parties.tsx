import { useState } from "react";
import { View } from "react-native";
import type { PartyKind, PartyPage } from "@dhagabook/shared";
import { api } from "../lib/client";
import { useDebounced, useLoad } from "../lib/hooks";
import { initials, rupees } from "../lib/format";
import { Async, Chips, Empty, Field, Row, Screen, Txt, t } from "../lib/ui";

type Tab = Extract<PartyKind, "customer" | "vendor" | "agent">;

export default function Parties() {
  const [kind, setKind] = useState<Tab>("customer");
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const list = useLoad(() => api.get<PartyPage>("/parties", { kind, q: dq, limit: 50 }), [kind, dq]);
  return (
    <Screen tab="Parties" title="Parties">
      <Field value={q} onChangeText={setQ} placeholder="Search" />
      <Chips value={kind} onChange={setKind} items={[{ value: "customer", label: "Customers" }, { value: "vendor", label: "Vendors" }, { value: "agent", label: "Agents" }]} />
      <Async load={list}>{(p) => p.items.length === 0 ? <Empty title="No parties" hint="Add parties on the web app." /> : (
        <>{p.items.map((x, i) => {
          const pay = kind === "vendor";
          return <Row key={x.id} first={i === 0} href={`/party/${x.id}`} title={x.name} sub={x.city}
            lead={<View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: t.primaryTint, alignItems: "center", justifyContent: "center" }}><Txt weight="700" tone={t.primary}>{initials(x.name)}</Txt></View>}
            right={rupees(pay ? x.owe : x.owes)} rightSub={pay ? "to pay" : "to receive"} />;
        })}</>
      )}</Async>
    </Screen>
  );
}
