import { useState } from "react";
import type { ChallanRow } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { useLoad, useSlice } from "../../lib/hooks";
import { inr, shortDate } from "../../lib/format";
import { ListScreen } from "../../lib/list";
import { DocRow } from "../../lib/ui-sales";
import { go } from "../../lib/ui";

type Tab = "all" | "open" | "cancelled";

/** Delivery challans: goods sent with a challan, before or without an invoice. Made from a sales order or invoice. */
export default function Challans() {
  const [tab, setTab] = useState<Tab>("all");
  const [q, setQ] = useState("");
  const list = useLoad(() => api.get<ChallanRow[]>("/challans"));
  const w = q.trim().toLowerCase();
  const all = (list.data ?? []).filter((r) => !r.archived && (tab === "all" || r.status === tab) && (!w || `${r.number} ${r.partyName} ${r.lrNo} ${r.docNumber ?? ""}`.toLowerCase().includes(w)));
  const { rows, pages } = useSlice(all, [tab, w]);
  return (
    <ListScreen archive="challan" title="Delivery challans" add={{ label: "New challan", href: "/challans/new" }} load={list} pages={pages} noun={["challan", "challans"]}
      search={{ value: q, onChange: setQ, placeholder: "Search challan, party or LR no" }}
      chips={{ value: tab, onChange: setTab, items: [{ value: "all", label: "All" }, { value: "open", label: "Sent" }, { value: "cancelled", label: "Cancelled" }] }}
      empty={{ narrowed: !!w || tab !== "all", title: "No challans yet", hint: "Make one against a sales order or bill." }}>
      {rows.map((r) => <DocRow key={r.id} number={r.number} party={r.partyName} amount={inr(r.qty)} badge={r.status === "cancelled" ? "Cancelled" : "Sent"} tone={r.status === "cancelled" ? "muted" : "good"}
        sub={[shortDate(r.date), r.docNumber ? `against ${r.docNumber}` : "", r.lrNo ? `LR ${r.lrNo}` : ""].filter(Boolean).join(" · ")} onPress={() => go(`/challans/${r.id}`)} />)}
    </ListScreen>
  );
}
