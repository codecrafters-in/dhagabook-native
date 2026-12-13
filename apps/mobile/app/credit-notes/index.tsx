import { useState } from "react";
import type { SalesDocPage } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { useDebounced, useLoad } from "../../lib/hooks";
import { sortCn, type CnSort } from "../../lib/cn-logic";
import { rupees, shortDate } from "../../lib/format";
import { Async, Badge, Chips, Empty, Field, Row, Screen, Txt, go } from "../../lib/ui";

type St = "all" | "active" | "cancelled";

/** Credit notes: goods returned by customers, rate differences and discounts given after the sale. */
export default function CreditNotes() {
  const [q, setQ] = useState("");
  const [st, setSt] = useState<St>("all");
  const [by, setBy] = useState<CnSort>("new");
  const dq = useDebounced(q);
  const list = useLoad(() => api.get<SalesDocPage>("/sales/docs", { kind: "credit_note", q: dq, limit: 100 }), [dq]);
  const fab = { label: "New credit note", href: "/credit-notes/new" };
  return (
    <Screen title="Credit notes" back="/menu" fab={fab} refresh={list}>
      <Field value={q} onChangeText={setQ} placeholder="Search credit note or customer" returnKeyType="search" />
      <Chips value={st} onChange={setSt} items={[{ value: "all", label: "All" }, { value: "active", label: "Active" }, { value: "cancelled", label: "Cancelled" }]} />
      <Chips value={by} onChange={setBy} items={[{ value: "new", label: "Newest" }, { value: "old", label: "Oldest" }, { value: "high", label: "Highest" }, { value: "low", label: "Lowest" }]} />
      <Async load={list}>{(p) => {
        const rows = sortCn(p.items.filter((d) => st === "all" || (st === "cancelled") === (d.status === "cancelled")), by);
        return rows.length === 0 ? <Empty title={dq || st !== "all" ? "No credit notes found" : "No credit notes yet"} hint={dq || st !== "all" ? "Try another search or filter." : "Make one when goods come back."} action={dq || st !== "all" ? undefined : fab} /> : (
          <>{rows.map((d, i) => (
            <Row key={d.id} first={i === 0} title={d.partyName} sub={`${d.number} · ${shortDate(d.date)}${d.against ? ` · against ${d.against}` : ""}${d.note ? ` · ${d.note}` : ""}`}
              right={<><Txt size={14} weight="700">{rupees(d.total)}</Txt>{d.status === "cancelled" ? <Badge label="Cancelled" tone="muted" /> : null}</>} onPress={() => go(`/credit-notes/${d.id}`)} />
          ))}</>
        );
      }}</Async>
    </Screen>
  );
}
