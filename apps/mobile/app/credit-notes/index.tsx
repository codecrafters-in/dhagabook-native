import { useState } from "react";
import type { SalesDocPage } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { useDebounced, usePages } from "../../lib/hooks";
import { PAGE } from "../../lib/pages";
import { rupees, shortDate } from "../../lib/format";
import { ListScreen } from "../../lib/list";
import { DocRow } from "../../lib/ui-sales";
import { go } from "../../lib/ui";

type Status = "all" | "active" | "cancelled";
type Sort = "new" | "old" | "high" | "low";
const SORTS: [Sort, string][] = [["new", "Newest"], ["old", "Oldest"], ["high", "Highest amount"], ["low", "Lowest amount"]];

/** Credit notes: goods returned by customers, rate differences and discounts given after the sale. */
export default function CreditNotes() {
  const [q, setQ] = useState("");
  const [st, setSt] = useState<Status>("all");
  const [sort, setSort] = useState<Sort>("new");
  const dq = useDebounced(q);
  const list = usePages((page) => api.get<SalesDocPage>("/sales/docs", { kind: "credit_note", archived: "0", q: dq, status: st === "all" ? undefined : st, page, limit: PAGE, sort }), [dq, st, sort]);
  return (
    <ListScreen archive="credit_note" title="Sale returns" add={{ label: "New sale return", href: "/credit-notes/new" }} load={list} pages={list.pages} noun={["sale return", "sale returns"]}
      search={{ value: q, onChange: setQ, placeholder: "Search sale return or customer" }}
      chips={{ value: st, onChange: setSt, items: [{ value: "all", label: "All" }, { value: "active", label: "Active" }, { value: "cancelled", label: "Cancelled" }] }}
      sort={{ value: sort, onChange: setSort, items: SORTS }}
      empty={{ narrowed: !!dq || st !== "all", title: "No sale returns yet", hint: "Make one when goods come back." }}>
      {list.data?.items.map((d) => (
        <DocRow key={d.id} number={d.number} party={d.partyName} amount={rupees(d.total)} badge={d.status === "cancelled" ? "Cancelled" : undefined}
          sub={[shortDate(d.date), d.against ? `against ${d.against}` : "", d.note].filter(Boolean).join(" · ")} onPress={() => go(`/credit-notes/${d.id}`)} />
      ))}
    </ListScreen>
  );
}
