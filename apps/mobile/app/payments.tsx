import { useState } from "react";
import { useLocalSearchParams } from "expo-router";
import type { ExpenseReport, PaymentItem } from "@dhagabook/shared";
import { api } from "../lib/client";
import { useDebounced, usePages } from "../lib/hooks";
import { rupees, shortDate, todayIso } from "../lib/format";
import { PERIOD_OPTIONS, periodLabel, periodRange, type Period } from "../lib/sales-filter";
import { PAGE } from "../lib/pages";
import { FilterSheet, ListScreen, Segments } from "../lib/list";
import { Lines } from "../lib/ui-items";
import { DocRow } from "../lib/ui-sales";
import { Row, go } from "../lib/ui";

type Tab = "receipt" | "payment" | "expense";
const FAB = { receipt: { label: "Receive payment", href: "/payment" }, payment: { label: "Pay supplier", href: "/payment?kind=payment" }, expense: { label: "Add expense", href: "/expense/new" } } as const;

type Sort = "new" | "old" | "high" | "low";
const SORTS: [Sort, string][] = [["new", "Newest"], ["old", "Oldest"], ["high", "Highest amount"], ["low", "Lowest amount"]];
const NOUN = { receipt: ["payment", "payments"], payment: ["payment", "payments"], expense: ["expense", "expenses"] } as const;

/** Money in, money out and expenses in one simple list. */
export default function Payments() {
  const params = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<Tab>(params.tab === "expenses" || params.tab === "expense" ? "expense" : params.tab === "payment" || params.tab === "paid" ? "payment" : "receipt");
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const [period, setPeriod] = useState<Period>("all");
  const range = periodRange(period);
  const [sheet, setSheet] = useState(false);
  const [sort, setSort] = useState<Sort>("new");
  const list = usePages(async (page) => {
    if (tab === "expense") {
      const all = (await api.get<ExpenseReport>("/expenses-report", { from: range.from ?? "2020-01-01", to: range.to ?? todayIso(), q: dq })).items;
      return { items: [] as PaymentItem[], exp: all.slice((page - 1) * PAGE, page * PAGE), found: all.length };
    }
    return { exp: [], ...await api.get<{ items: PaymentItem[]; found?: number }>("/payments", { archived: "0", kind: tab, q: dq, page, limit: PAGE, sort, from: range.from, to: range.to }) };
  }, [tab, dq, period, sort]);
  const active = period === "all" ? 0 : 1, noun = NOUN[tab];
  return (
    <ListScreen archive={tab === "expense" ? "expense" : tab === "receipt" ? "receipt" : "payout"} title="Money" add={FAB[tab]} load={list} pages={list.pages} noun={noun}
      tabs={<Segments value={tab} onChange={setTab} items={[{ value: "receipt", label: "Received" }, { value: "payment", label: "Paid" }, { value: "expense", label: "Expenses" }]} />}
      search={{ value: q, onChange: setQ, placeholder: tab === "expense" ? "Search expenses" : "Search party or number", onFilters: () => setSheet(true), active }}
      sort={tab === "expense" ? undefined : { value: sort, onChange: setSort, items: SORTS }} tags={active ? [{ label: periodLabel(period), clear: () => setPeriod("all") }] : []}
      empty={{ narrowed: !!dq || !!active, title: tab === "receipt" ? "No payments received" : tab === "payment" ? "No payments made" : "No expenses", hint: tab === "expense" ? "Add your first expense." : "Nothing here yet." }}
      sheets={(
        <FilterSheet visible={sheet} onClose={() => setSheet(false)} active={active} onClear={() => setPeriod("all")} pages={list.pages} busy={list.loading || !list.data} noun={noun}>
          <Lines value={period} onChange={(v) => setPeriod(v as Period)} items={PERIOD_OPTIONS.filter((x) => x.value !== "custom")} />
        </FilterSheet>
      )}>
      {list.data?.exp.map((e) => <Row key={e.id} href={`/expense/${e.id}`} title={e.category} sub={`${shortDate(e.date)} · ${e.paidTo || e.mode}`} right={rupees(e.amount)} rightSub={e.accountName} />)}
      {list.data?.items.map((x) => <DocRow key={x.id} number={x.number} party={x.partyName} amount={rupees(x.amount)} badge={x.status === "cancelled" ? "Cancelled" : undefined}
        sub={[shortDate(x.date), x.mode, x.reference].filter(Boolean).join(" · ")} onPress={() => go(`/payment/${x.id}`)} />)}
    </ListScreen>
  );
}
