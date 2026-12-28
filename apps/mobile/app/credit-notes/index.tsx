import { useState } from "react";
import { useLocalSearchParams } from "expo-router";
import type { SalesDocPage } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { useDebounced, usePages } from "../../lib/hooks";
import { PAGE } from "../../lib/pages";
import { rupees, shortDate, todayIso } from "../../lib/format";
import { ListScreen } from "../../lib/list";
import { DocRow } from "../../lib/ui-sales";
import { go } from "../../lib/ui";

type Status = "all" | "active" | "cancelled";
type Sort = "new" | "old" | "high" | "low";
const SORTS: [Sort, string][] = [["new", "Newest"], ["old", "Oldest"], ["high", "Highest amount"], ["low", "Lowest amount"]];

/** Credit notes: goods returned by customers, rate differences and discounts given after the sale. */
export default function CreditNotes() {
  /** Opened from Home: the returns of this month. */
  const only = useLocalSearchParams<{ month?: string }>().month === "1";
  const [q, setQ] = useState("");
  const [st, setSt] = useState<Status>(only ? "active" : "all"), [month, setMonth] = useState(only), from = month ? `${todayIso().slice(0, 7)}-01` : undefined;
  const [sort, setSort] = useState<Sort>("new");
  const dq = useDebounced(q);
  const list = usePages((page) => api.get<SalesDocPage>("/sales/docs", { kind: "credit_note", archived: "0", q: dq, from, status: st === "all" ? undefined : st, page, limit: PAGE, sort }), [dq, st, sort, from]);
  return (
    <ListScreen archive="credit_note" title="Sale returns" add={{ label: "New sale return", href: "/credit-notes/new" }} load={list} pages={list.pages} noun={["sale return", "sale returns"]}
      search={{ value: q, onChange: setQ, placeholder: "Search sale return or customer" }}
      chips={{ value: st, onChange: setSt, items: [{ value: "all", label: "All" }, { value: "active", label: "Active" }, { value: "cancelled", label: "Cancelled" }] }}
      sort={{ value: sort, onChange: setSort, items: SORTS }} tags={month ? [{ label: "This month", clear: () => setMonth(false) }] : []}
      empty={{ narrowed: !!dq || st !== "all" || month, title: "No sale returns yet", hint: "Make one when goods come back." }}>
      {list.data?.items.map((d) => (
        <DocRow key={d.id} number={d.number} party={d.partyName} amount={rupees(d.total)} badge={d.status === "cancelled" ? "Cancelled" : undefined}
          sub={[shortDate(d.date), d.against ? `against ${d.against}` : "", d.note].filter(Boolean).join(" · ")} onPress={() => go(`/credit-notes/${d.id}`)} />
      ))}
    </ListScreen>
  );
}
