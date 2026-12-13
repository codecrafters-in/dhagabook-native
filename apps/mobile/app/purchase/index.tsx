import { useState } from "react";
import type { SalesDocPage } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { useDebounced, useLoad } from "../../lib/hooks";
import { docStatus } from "../../lib/forms";
import { rupees, shortDate } from "../../lib/format";
import { Async, Badge, Chips, Empty, Field, Row, Screen, Txt } from "../../lib/ui";

type Filter = "all" | "unpaid" | "paid";

/** Vendor bills: what you bought and still owe. */
export default function Purchases() {
  const [f, setF] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const list = useLoad(() => api.get<SalesDocPage>("/purchase/docs", { q: dq, pay: f === "all" ? undefined : f, limit: 50 }), [f, dq]);
  const fab = { label: "New purchase", href: "/quick-sale?kind=bill" };
  return (
    <Screen title="Purchases" back="/menu" fab={fab} refresh={list}>
      <Field value={q} onChangeText={setQ} placeholder="Search vendor or bill no." returnKeyType="search" />
      <Chips value={f} onChange={setF} items={[{ value: "all", label: "All" }, { value: "unpaid", label: "To pay" }, { value: "paid", label: "Paid" }]} />
      <Async load={list}>{(p) => p.items.length === 0 ? <Empty title={dq || f !== "all" ? "No bills found" : "No purchase bills yet"} hint={dq || f !== "all" ? "Try another search or filter." : "Record what you bought from a vendor."} action={dq || f !== "all" ? undefined : fab} /> : (
        <>{p.items.map((d, i) => {
          const st = docStatus(d);
          return <Row key={d.id} first={i === 0} href={`/invoice/${d.id}?kind=bill`} title={d.partyName} sub={`${d.vendorBillNo || d.number || "Draft"} · ${shortDate(d.date)}`}
            right={<><Txt size={14} weight="700">{rupees(d.total)}</Txt><Badge label={st === "Unpaid" ? "To pay" : st} tone={st === "Paid" ? "good" : st === "Unpaid" ? "warn" : "muted"} /></>} />;
        })}</>
      )}</Async>
    </Screen>
  );
}
