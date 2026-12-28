import { useState } from "react";
import { useLocalSearchParams } from "expo-router";
import type { DocSummary, SalesDocItem, SalesDocPage } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { useDebounced, useLoad, usePages } from "../../lib/hooks";
import { PAGE } from "../../lib/pages";
import { rupees, todayIso } from "../../lib/format";
import { allRows, pageOf } from "../../lib/all-rows";
import { dueInWeek } from "../../lib/home-logic";
import { plusDays } from "../../lib/sales-calc";
import { FilterSheet, ListScreen, Stats } from "../../lib/list";
import { BillRow, BuyTabs, DateFilter, dateTags } from "../../lib/purchase-bits";
import { t } from "../../lib/ui";

type Status = "all" | "week" | "draft" | "unpaid" | "overdue" | "part" | "paid" | "cancelled";
type Sort = "new" | "old" | "high" | "due";
const FILTER: Record<Status, Record<string, string>> = { all: {}, week: { pay: "unpaid" }, draft: { status: "draft" }, unpaid: { pay: "unpaid" }, overdue: { pay: "overdue" }, part: { pay: "part" }, paid: { pay: "paid" }, cancelled: { status: "cancelled" } };
const SORTS: [Sort, string][] = [["new", "Newest"], ["old", "Oldest"], ["high", "Highest amount"], ["due", "Due date"]];
const NOUN = ["bill", "bills"] as const;

/** Vendor bills: what you bought and still owe. Search, status chips, sort, date filter, pay in one tap. */
export default function Purchases() {
  const { f: start, p } = useLocalSearchParams<{ f?: string; /** "month": this month only. */ p?: string }>(), today = todayIso();
  const [f, setF] = useState<Status>(start && start in FILTER ? (start as Status) : "all");
  const [sort, setSort] = useState<Sort>("new");
  const [q, setQ] = useState("");
  const [from, setFrom] = useState(p === "month" ? `${today.slice(0, 7)}-01` : "");
  const [to, setTo] = useState("");
  const [sheet, setSheet] = useState(false);
  const dq = useDebounced(q);
  const list = usePages(async (page) => f === "week" ? pageOf(dueInWeek((await allRows<SalesDocItem>("/purchase/docs", { kind: "bill", archived: "0", q: dq, from, to, pay: "unpaid" })).all, today, plusDays(today, 7)), page, PAGE) : api.get<SalesDocPage>("/purchase/docs", { kind: "bill", archived: "0", q: dq, from, to, page, limit: PAGE, sort, ...FILTER[f] }), [f, dq, from, to, sort]);
  const sum = useLoad(() => api.get<DocSummary>("/purchase/summary").catch(() => null), []);
  const dates = { from, to, setFrom, setTo }, active = from || to ? 1 : 0;
  return (
    <ListScreen archive="bill,purchase_draft" title="Purchase" add={{ label: "New purchase bill", href: "/purchase/new" }} load={list} pages={list.pages} noun={NOUN} tabs={<BuyTabs current="bill" />}
      search={{ value: q, onChange: setQ, placeholder: "Search bill or supplier", onFilters: () => setSheet(true), active }}
      chips={{ value: f, onChange: setF, items: [{ value: "all", label: "All" }, { value: "unpaid", label: "Due" }, { value: "week", label: "Due in 7 days" }, { value: "overdue", label: "Overdue" }, { value: "part", label: "Part paid" }, { value: "paid", label: "Paid" }, { value: "draft", label: "Draft" }, { value: "cancelled", label: "Cancelled" }] }}
      sort={f === "draft" || f === "week" ? undefined : { value: sort, onChange: setSort, items: SORTS }} tags={dateTags(dates)}
      summary={sum.data ? <Stats items={[{ label: "You owe", value: rupees(sum.data.owed), tone: t.pay.text, note: `${sum.data.owedParties} supplier${sum.data.owedParties === 1 ? "" : "s"}` }, { label: "Due this week", value: rupees(sum.data.dueWeek), note: `${sum.data.dueWeekCount} bill${sum.data.dueWeekCount === 1 ? "" : "s"}` }]} /> : null}
      empty={{ narrowed: !!(dq || active || f !== "all"), title: "No purchase bills yet", hint: "Record what you bought from a supplier when goods arrive." }}
      sheets={<FilterSheet visible={sheet} onClose={() => setSheet(false)} active={active} onClear={() => { setFrom(""); setTo(""); }} pages={list.pages} busy={list.loading || !list.data} noun={NOUN}><DateFilter {...dates} /></FilterSheet>}>
      {list.data?.items.map((d) => <BillRow key={d.id} d={d} />)}
    </ListScreen>
  );
}
