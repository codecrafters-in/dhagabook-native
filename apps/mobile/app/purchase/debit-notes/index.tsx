import { useState } from "react";
import { useLocalSearchParams } from "expo-router";
import type { SalesDocPage } from "@dhagabook/shared";
import { api } from "../../../lib/client";
import { useDebounced, usePages } from "../../../lib/hooks";
import { PAGE } from "../../../lib/pages";
import { rupees, shortDate, todayIso } from "../../../lib/format";
import { ListScreen } from "../../../lib/list";
import { BuyTabs } from "../../../lib/purchase-bits";
import { DocRow } from "../../../lib/ui-sales";
import { go } from "../../../lib/ui";

type Status = "all" | "active" | "cancelled";
type Sort = "new" | "old" | "high" | "low";
const SORTS: [Sort, string][] = [["new", "Newest"], ["old", "Oldest"], ["high", "Highest amount"], ["low", "Lowest amount"]];

/** Debit notes: goods returned to a vendor or a claim against a bill. */
export default function DebitNotes() {
  /** Opened from Home: the returns of this month. */
  const only = useLocalSearchParams<{ month?: string }>().month === "1";
  const [q, setQ] = useState("");
  const [st, setSt] = useState<Status>(only ? "active" : "all"), [month, setMonth] = useState(only), from = month ? `${todayIso().slice(0, 7)}-01` : undefined;
  const [sort, setSort] = useState<Sort>("new");
  const dq = useDebounced(q);
  const list = usePages((page) => api.get<SalesDocPage>("/purchase/docs", { kind: "debit_note", archived: "0", q: dq, from, status: st === "all" ? undefined : st, page, limit: PAGE, sort }), [dq, st, sort, from]);
  return (
    <ListScreen archive="debit_note" title="Purchase" add={{ label: "New purchase return", href: "/purchase/debit-notes/new" }} load={list} pages={list.pages} noun={["purchase return", "purchase returns"]} tabs={<BuyTabs current="debit" />}
      search={{ value: q, onChange: setQ, placeholder: "Search note, bill or supplier" }}
      chips={{ value: st, onChange: setSt, items: [{ value: "all", label: "All" }, { value: "active", label: "Active" }, { value: "cancelled", label: "Cancelled" }] }}
      sort={{ value: sort, onChange: setSort, items: SORTS }} tags={month ? [{ label: "This month", clear: () => setMonth(false) }] : []}
      empty={{ narrowed: !!dq || st !== "all" || month, title: "No purchase returns yet", hint: "Return goods or claim from a supplier against a bill." }}>
      {list.data?.items.map((d) => (
        <DocRow key={d.id} number={d.number} party={d.partyName} amount={rupees(d.total)} badge={d.status === "cancelled" ? "Cancelled" : undefined}
          sub={[shortDate(d.date), d.against ? `against ${d.against}` : "", d.note].filter(Boolean).join(" · ")} onPress={() => go(`/purchase/debit-notes/${d.id}`)} />
      ))}
    </ListScreen>
  );
}
