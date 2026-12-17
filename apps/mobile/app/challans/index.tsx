import { useState } from "react";
import type { ChallanRow } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { useLoad } from "../../lib/hooks";
import { inr, shortDate } from "../../lib/format";
import { Async, Badge, Chips, Empty, Field, Row, Screen } from "../../lib/ui";

type Tab = "all" | "open" | "cancelled";

/** Delivery challans: goods sent with a challan, before or without an invoice. Made from a sales order or invoice. */
export default function Challans() {
  const [tab, setTab] = useState<Tab>("all");
  const [q, setQ] = useState("");
  const list = useLoad(() => api.get<ChallanRow[]>("/challans"));
  return (
    <Screen title="Delivery challans" back="/menu" fab={{ label: "New challan", href: "/challans/new" }} refresh={list}>
      <Field value={q} onChangeText={setQ} placeholder="Search challan, party or LR no" returnKeyType="search" />
      <Chips value={tab} onChange={setTab} items={[{ value: "all", label: "All" }, { value: "open", label: "Sent" }, { value: "cancelled", label: "Cancelled" }]} />
      <Async load={list}>{(rows) => {
        const w = q.trim().toLowerCase();
        const shown = rows.filter((r) => (tab === "all" || r.status === tab) && (!w || `${r.number} ${r.partyName} ${r.lrNo} ${r.docNumber ?? ""}`.toLowerCase().includes(w)));
        return shown.length === 0 ? <Empty title="No challans yet" hint="Open a sales order or invoice and make a delivery challan." action={{ label: "Choose a sales order", href: "/challans/new" }} /> : (
          <>{shown.map((r, i) => <Row key={r.id} first={i === 0} href={`/challans/${r.id}`} title={r.partyName} sub={`${r.number} · ${shortDate(r.date)} · ${r.docNumber ? `Against ${r.docNumber}` : "No document"}${r.lrNo ? ` · LR ${r.lrNo}` : ""}`}
            right={<>{inr(r.qty)}<Badge label={r.status === "cancelled" ? "Cancelled" : "Sent"} tone={r.status === "cancelled" ? "warn" : "good"} /></>} />)}</>
        );
      }}</Async>
    </Screen>
  );
}
