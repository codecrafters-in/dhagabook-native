import { useState } from "react";
import type { SalesDocPage } from "@dhagabook/shared";
import { api } from "../../../lib/client";
import { useDebounced, useLoad } from "../../../lib/hooks";
import { rupees, shortDate } from "../../../lib/format";
import { BuyTabs } from "../../../lib/purchase-bits";
import { Async, Badge, Empty, Field, Row, Screen, Txt, go } from "../../../lib/ui";

/** Debit notes: goods returned to a vendor or a claim against a bill. */
export default function DebitNotes() {
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const list = useLoad(() => api.get<SalesDocPage>("/purchase/docs", { kind: "debit_note", q: dq, limit: 50 }), [dq]);
  const fab = { label: "Debit note", href: "/purchase/debit-notes/new" };
  return (
    <Screen title="Debit notes" back="/menu" fab={fab} refresh={list}>
      <BuyTabs current="debit" />
      <Field value={q} onChangeText={setQ} placeholder="Search note, bill or vendor" returnKeyType="search" />
      <Async load={list}>{(p) => p.items.length === 0 ? <Empty title={dq ? "No debit notes found" : "No debit notes yet"} hint={dq ? "Try another search." : "Return goods or claim from a vendor against a bill."} action={dq ? undefined : fab} /> : (
        <>{p.items.map((d, i) => (
          <Row key={d.id} first={i === 0} title={d.partyName} sub={`${d.number} · ${shortDate(d.date)}${d.against ? ` · against ${d.against}` : ""}`}
            right={<><Txt size={14} weight="700">{rupees(d.total)}</Txt>{d.status === "cancelled" ? <Badge label="Cancelled" tone="muted" /> : null}</>} onPress={() => go(`/purchase/debit-notes/${d.id}`)} />
        ))}</>
      )}</Async>
    </Screen>
  );
}
