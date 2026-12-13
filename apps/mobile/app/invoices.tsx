import { useState } from "react";
import type { SalesDocPage } from "@dhagabook/shared";
import { api } from "../lib/client";
import { useDebounced, useLoad } from "../lib/hooks";
import { docStatus } from "../lib/forms";
import { rupees, shortDate } from "../lib/format";
import { Async, Badge, Chips, Empty, Field, Row, Screen, Txt } from "../lib/ui";

type Filter = "all" | "unpaid" | "draft" | "paid";

export default function Invoices() {
  const [f, setF] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const list = useLoad(() => (f === "draft" ? api.get<SalesDocPage>("/sales/drafts", { q: dq, limit: 50 }) : api.get<SalesDocPage>("/sales/docs", { kind: "invoice", q: dq, pay: f === "all" ? undefined : f, limit: 50 })), [f, dq]);
  const fab = { label: "New bill", href: "/quick-sale" };
  return (
    <Screen tab="Sell" title="Sales" fab={fab}>
      <Field value={q} onChangeText={setQ} placeholder="Search customer or invoice no." />
      <Chips value={f} onChange={setF} items={[{ value: "all", label: "All" }, { value: "unpaid", label: "Unpaid" }, { value: "paid", label: "Paid" }, { value: "draft", label: "Draft" }]} />
      <Async load={list}>{(p) => p.items.length === 0 ? <Empty title={dq || f !== "all" ? "No invoices found" : "No invoices yet"} hint={dq || f !== "all" ? "Try another search or filter." : "Make your first bill."} action={dq || f !== "all" ? undefined : { ...fab, label: "New bill" }} /> : (
        <>{p.items.map((d, i) => {
          const st = docStatus(d);
          return <Row key={d.id} first={i === 0} href={`/invoice/${d.id}`} title={d.partyName} sub={`${d.number || "Draft"} · ${shortDate(d.date)}`}
            right={<><Txt size={14} weight="700">{rupees(d.total)}</Txt><Badge label={st} tone={st === "Paid" ? "good" : st === "Unpaid" ? "warn" : "muted"} /></>} />;
        })}</>
      )}</Async>
    </Screen>
  );
}
