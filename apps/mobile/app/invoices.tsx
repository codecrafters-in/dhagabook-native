import { useState } from "react";
import type { SalesDocItem, SalesDocPage } from "@dhagabook/shared";
import { api } from "../lib/client";
import { useLoad } from "../lib/hooks";
import { rupees, shortDate } from "../lib/format";
import { Async, Badge, Chips, Empty, Row, Screen, Txt } from "../lib/ui";

type Filter = "all" | "unpaid" | "draft" | "paid";
const status = (d: SalesDocItem) => (d.status === "draft" ? "Draft" : d.outstanding > 0 ? "Unpaid" : "Paid");

export default function Invoices() {
  const [f, setF] = useState<Filter>("all");
  const list = useLoad(() => api.get<SalesDocPage>(f === "draft" ? "/sales/drafts" : "/sales/docs", f === "draft" ? { limit: 50 } : { kind: "invoice", pay: f === "unpaid" || f === "paid" ? f : undefined, limit: 50 }), [f]);
  return (
    <Screen tab="Sell" title="Invoices" fab={{ label: "New bill", href: "/quick-sale" }}>
      <Chips value={f} onChange={setF} items={[{ value: "all", label: "All" }, { value: "unpaid", label: "Unpaid" }, { value: "draft", label: "Draft" }, { value: "paid", label: "Paid" }]} />
      <Async load={list}>{(p) => p.items.length === 0 ? <Empty title="No invoices" hint="Tap New bill to make one." /> : (
        <>{p.items.map((d, i) => {
          const st = status(d);
          return <Row key={d.id} first={i === 0} href={`/invoice/${d.id}`} title={d.partyName} sub={`${d.number || "Draft"} · ${shortDate(d.date)}`}
            right={<><Txt size={14} weight="700">{rupees(d.total)}</Txt><Badge label={st} tone={st === "Paid" ? "good" : st === "Unpaid" ? "warn" : "muted"} /></>} />;
        })}</>
      )}</Async>
    </Screen>
  );
}
