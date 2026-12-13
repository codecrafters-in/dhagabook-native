import { useState } from "react";
import { View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import type { PartyKind, PartyPage } from "@dhagabook/shared";
import { api } from "../lib/client";
import { useDebounced, useLoad } from "../lib/hooks";
import { initials, rupees } from "../lib/format";
import { sendReminders } from "../lib/remind";
import { useSelection } from "../lib/selection";
import { friendlyError } from "../lib/errors";
import { ConfirmSheet, InfoSheet } from "../lib/sheets";
import { ActionBar, Async, Button, Chips, Empty, Field, Row, Screen, Txt, t } from "../lib/ui";

type Tab = Extract<PartyKind, "customer" | "vendor">;

export default function Parties() {
  const params = useLocalSearchParams<{ kind?: string }>();
  const [kind, setKind] = useState<Tab>(params.kind === "vendor" ? "vendor" : "customer");
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const list = useLoad(() => api.get<PartyPage>("/parties", { kind, q: dq, limit: 50 }), [kind, dq]);
  const pick = useSelection();
  const [archiving, setArchiving] = useState(false);
  const [info, setInfo] = useState("");
  const pay = kind === "vendor";
  const items = list.data?.items ?? [];

  async function remind() {
    const dues = items.filter((x) => pick.has(x.id)).map((x) => ({ name: x.name, amount: x.owes, phone: x.phone }));
    const m = await sendReminders(dues);
    if (m) setInfo(m); else pick.clear();
  }
  async function archive() {
    const ids = [...pick.sel];
    const fails: string[] = [];
    for (const id of ids) { try { await api.patch(`/parties/${id}`, { archived: true }); } catch (x) { fails.push(`${items.find((p) => p.id === id)?.name ?? "Party"}: ${friendlyError(x)}`); } }
    pick.clear(); list.reload();
    if (fails.length) throw new Error(`${ids.length - fails.length} of ${ids.length} archived. ${fails.join(" ")}`);
  }

  return (
    <Screen tab="Parties" title="Parties" fab={{ label: "Add party", href: `/party/new?kind=${kind}` }} refresh={list}
      select={{ count: pick.count, total: items.length, onClose: pick.clear, onAll: () => pick.all(items.map((x) => x.id)) }}
      bottom={pick.active ? (
        <ActionBar>
          {!pay ? <Button kind="ghost" label="Send reminder" onPress={() => void remind()} /> : null}
          <Button kind="danger" label="Archive" onPress={() => setArchiving(true)} />
        </ActionBar>
      ) : undefined}>
      <Field value={q} onChangeText={setQ} placeholder={`Search ${pay ? "vendors" : "customers"}`} returnKeyType="search" />
      <Chips value={kind} onChange={(k) => { setKind(k); pick.clear(); }} items={[{ value: "customer", label: "Customers" }, { value: "vendor", label: "Vendors" }]} />
      <Async load={list}>{(p) => p.items.length === 0 ? <Empty title={dq ? "No match" : pay ? "No vendors yet" : "No customers yet"} hint={dq ? "Try another name." : "Add one to start billing."} action={dq ? undefined : { label: "Add party", href: `/party/new?kind=${kind}` }} /> : (
        <>
          {!pick.active ? <Txt size={12} tone={t.muted}>Tip: press and hold a row to select several.</Txt> : null}
          {p.items.map((x, i) => {
            const amt = pay ? x.owe : x.owes;
            return <Row key={x.id} first={i === 0} href={pick.active ? undefined : `/party/${x.id}`} onPress={pick.active ? () => pick.toggle(x.id) : undefined} onLongPress={() => pick.toggle(x.id)} selecting={pick.active} selected={pick.has(x.id)} title={x.name} sub={x.city || x.phone}
              lead={pick.active ? undefined : <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: t.primaryTint, alignItems: "center", justifyContent: "center" }}><Txt weight="700" tone={t.primary}>{initials(x.name)}</Txt></View>}
              right={amt > 0 ? rupees(amt) : "Settled"} rightSub={amt > 0 ? (pay ? "to pay" : "to receive") : undefined} />;
          })}
        </>
      )}</Async>
      <ConfirmSheet visible={archiving} onClose={() => setArchiving(false)} title={`Archive ${pick.count} ${pick.count > 1 ? "parties" : "party"}?`}
        message="They are hidden from lists and pickers. Their bills and balances stay in your books." confirmLabel="Archive" onConfirm={archive} />
      <InfoSheet visible={!!info} title="Reminder" message={info} onClose={() => setInfo("")} />
    </Screen>
  );
}
