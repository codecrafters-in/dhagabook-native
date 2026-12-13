import { useState } from "react";
import { View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import type { PartyKind, PartyPage } from "@dhagabook/shared";
import { api } from "../lib/client";
import { useDebounced, useLoad } from "../lib/hooks";
import { initials, rupees } from "../lib/format";
import { Async, Chips, Empty, Field, Row, Screen, Txt, t } from "../lib/ui";

type Tab = Extract<PartyKind, "customer" | "vendor">;

export default function Parties() {
  const params = useLocalSearchParams<{ kind?: string }>();
  const [kind, setKind] = useState<Tab>(params.kind === "vendor" ? "vendor" : "customer");
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const list = useLoad(() => api.get<PartyPage>("/parties", { kind, q: dq, limit: 50 }), [kind, dq]);
  const pay = kind === "vendor";
  return (
    <Screen tab="Parties" title="Parties" fab={{ label: "Add party", href: `/party/new?kind=${kind}` }}>
      <Field value={q} onChangeText={setQ} placeholder={`Search ${pay ? "vendors" : "customers"}`} />
      <Chips value={kind} onChange={setKind} items={[{ value: "customer", label: "Customers" }, { value: "vendor", label: "Vendors" }]} />
      <Async load={list}>{(p) => p.items.length === 0 ? <Empty title={dq ? "No match" : pay ? "No vendors yet" : "No customers yet"} hint={dq ? "Try another name." : "Add one to start billing."} action={dq ? undefined : { label: "Add party", href: `/party/new?kind=${kind}` }} /> : (
        <>{p.items.map((x, i) => {
          const amt = pay ? x.owe : x.owes;
          return <Row key={x.id} first={i === 0} href={`/party/${x.id}`} title={x.name} sub={x.city || x.phone}
            lead={<View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: t.primaryTint, alignItems: "center", justifyContent: "center" }}><Txt weight="700" tone={t.primary}>{initials(x.name)}</Txt></View>}
            right={amt > 0 ? rupees(amt) : "Settled"} rightSub={amt > 0 ? (pay ? "to pay" : "to receive") : undefined} />;
        })}</>
      )}</Async>
    </Screen>
  );
}
