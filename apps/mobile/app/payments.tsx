import { useState } from "react";
import { useLocalSearchParams } from "expo-router";
import type { ExpenseReport, PaymentItem } from "@dhagabook/shared";
import { allRows, pageOf } from "../lib/all-rows";
import { api } from "../lib/client";
import { useDebounced, usePages } from "../lib/hooks";
import { rupees, shortDate, todayIso } from "../lib/format";
import { PERIOD_OPTIONS, periodLabel, periodRange, type Period } from "../lib/sales-filter";
import { PAGE } from "../lib/pages";
import { FilterSheet, ListScreen, Segments } from "../lib/list";
import { Lines } from "../lib/ui-items";
import { DocRow } from "../lib/ui-sales";
import { Row, go } from "../lib/ui";

type Tab = "receipt" | "payment" | "cheque" | "expense";
const FAB = { receipt: { label: "Receive payment", href: "/payment" }, payment: { label: "Pay supplier", href: "/payment?kind=payment" }, cheque: { label: "Receive payment", href: "/payment" }, expense: { label: "Add expense", href: "/expense/new" } } as const;

type Sort = "new" | "old" | "high" | "low";
const SORTS: [Sort, string][] = [["new", "Newest"], ["old", "Oldest"], ["high", "Highest amount"], ["low", "Lowest amount"]];
const NOUN = { receipt: ["payment", "payments"], payment: ["payment", "payments"], cheque: ["cheque to clear", "cheques to clear"], expense: ["expense", "expenses"] } as const;

/** Money in, money out and expenses in one simple list. */
export default function Payments() {
  const params = useLocalSearchParams<{ tab?: string; /** "month": this month only. */ p?: string }>();
  const [tab, setTab] = useState<Tab>(params.tab === "expenses" || params.tab === "expense" ? "expense" : params.tab === "cheque" ? "cheque" : params.tab === "payment" || params.tab === "paid" ? "payment" : "receipt");
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const [period, setPeriod] = useState<Period>(params.p === "month" ? "month" : "all");
  const range = periodRange(period);
  const [sheet, setSheet] = useState(false);
  const [sort, setSort] = useState<Sort>("new");
  const list = usePages(async (page) => {
    if (tab === "expense") {
      const all = (await api.get<ExpenseReport>("/expenses-report", { from: range.from ?? "2020-01-01", to: range.to ?? todayIso(), q: dq })).items;
      return { items: [] as PaymentItem[], exp: all.slice((page - 1) * PAGE, page * PAGE), found: all.length };
    }
    // Cheques written or received that the bank has not cleared yet, both ways, the oldest first.
    if (tab === "cheque") return { exp: [], ...pageOf((await allRows<PaymentItem>("/payments", { cheques: "1", archived: "0", q: dq, from: range.from, to: range.to })).all.filter((x) => x.chequeStatus === "pending" && x.status === "confirmed").sort((a, b) => a.date.localeCompare(b.date)), page, PAGE) };
    return { exp: [], ...await api.get<{ items: PaymentItem[]; found?: number }>("/payments", { archived: "0", kind: tab, q: dq, page, limit: PAGE, sort, from: range.from, to: range.to }) };
  }, [tab, dq, period, sort]);
  const active = period === "all" ? 0 : 1, noun = NOUN[tab];
  return (
    <ListScreen archive={tab === "expense" ? "expense" : tab === "receipt" ? "receipt" : "payout"} title="Money" add={FAB[tab]} load={list} pages={list.pages} noun={noun}
      tabs={<Segments value={tab} onChange={setTab} items={[{ value: "receipt", label: "Received" }, { value: "payment", label: "Paid" }, { value: "cheque", label: "Cheques" }, { value: "expense", label: "Expenses" }]} />}
      search={{ value: q, onChange: setQ, placeholder: tab === "expense" ? "Search expenses" : "Search party or number", onFilters: () => setSheet(true), active }}
      sort={tab === "expense" || tab === "cheque" ? undefined : { value: sort, onChange: setSort, items: SORTS }} tags={active ? [{ label: periodLabel(period), clear: () => setPeriod("all") }] : []}
      empty={{ narrowed: !!dq || !!active, title: tab === "receipt" ? "No payments received" : tab === "payment" ? "No payments made" : tab === "cheque" ? "No cheques to clear" : "No expenses", hint: tab === "expense" ? "Add your first expense." : "Nothing here yet." }}
      sheets={(
        <FilterSheet visible={sheet} onClose={() => setSheet(false)} active={active} onClear={() => setPeriod("all")} pages={list.pages} busy={list.loading || !list.data} noun={noun}>
          <Lines value={period} onChange={(v) => setPeriod(v as Period)} items={PERIOD_OPTIONS.filter((x) => x.value !== "custom")} />
        </FilterSheet>
      )}>
      {list.data?.exp.map((e) => <Row key={e.id} href={`/expense/${e.id}`} title={e.category} sub={`${shortDate(e.date)} · ${e.paidTo || e.mode}`} right={rupees(e.amount)} rightSub={e.accountName} />)}
      {list.data?.items.map((x) => <DocRow key={x.id} number={x.number} party={x.partyName} amount={rupees(x.amount)} badge={x.status === "cancelled" ? "Cancelled" : tab === "cheque" ? (x.kind === "receipt" ? "Received" : "Paid") : undefined}
        sub={[shortDate(x.date), x.mode, x.reference].filter(Boolean).join(" · ")} onPress={() => go(`/payment/${x.id}`)} />)}
    </ListScreen>
  );
}
