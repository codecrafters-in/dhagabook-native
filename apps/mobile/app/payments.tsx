import { useState } from "react";
import { useLocalSearchParams } from "expo-router";
import type { ExpenseReport, PaymentItem } from "@dhagabook/shared";
import { api } from "../lib/client";
import { useDebounced, useLoad } from "../lib/hooks";
import { rupees, shortDate, todayIso } from "../lib/format";
import { PERIODS, periodRange, type Period } from "../lib/sales-filter";
import { Pick } from "../lib/ui-sales";
import { Async, Chips, Empty, Field, Row, Screen } from "../lib/ui";

type Tab = "receipt" | "payment" | "expense";
const FAB = { receipt: { label: "Receive payment", href: "/payment" }, payment: { label: "Pay vendor", href: "/payment?kind=payment" }, expense: { label: "Add expense", href: "/expense/new" } } as const;

/** Money in, money out and expenses in one simple list. */
export default function Payments() {
  const params = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<Tab>(params.tab === "expenses" || params.tab === "expense" ? "expense" : params.tab === "payment" || params.tab === "paid" ? "payment" : "receipt");
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const [period, setPeriod] = useState<Period>("all");
  const range = periodRange(period);
  const list = useLoad(async () => {
    if (tab === "expense") return { pay: [] as PaymentItem[], exp: (await api.get<ExpenseReport>("/expenses-report", { from: range.from ?? "2020-01-01", to: range.to ?? todayIso(), q: dq })).items };
    const r = await api.get<{ items: PaymentItem[] }>("/payments", { kind: tab, q: dq, limit: 50, from: range.from, to: range.to });
    return { pay: r.items, exp: [] };
  }, [tab, dq, period]);
  return (
    <Screen title="Money" back="/menu" fab={FAB[tab]} refresh={list}>
      <Chips value={tab} onChange={setTab} items={[{ value: "receipt", label: "Received" }, { value: "payment", label: "Paid" }, { value: "expense", label: "Expenses" }]} />
      <Field value={q} onChangeText={setQ} placeholder={tab === "expense" ? "Search expenses" : "Search party"} returnKeyType="search" />
      <Pick value={period} onChange={(v) => setPeriod(v as Period)} options={PERIODS.filter(([v]) => v !== "custom").map(([v, l]) => ({ value: v, label: l }))} />
      <Async load={list}>{({ pay, exp }) => tab === "expense" ? (exp.length === 0 ? <Empty title="No expenses" hint="Add your first expense." action={FAB.expense} /> : (
        <>{exp.map((e, i) => <Row key={e.id} first={i === 0} href={`/expense/${e.id}`} title={e.category} sub={`${shortDate(e.date)} · ${e.paidTo || e.mode}`} right={rupees(e.amount)} rightSub={e.accountName} />)}</>
      )) : pay.length === 0 ? <Empty title={tab === "receipt" ? "No payments received" : "No payments made"} hint="Nothing here yet." action={FAB[tab]} /> : (
        <>{pay.map((x, i) => <Row key={x.id} first={i === 0} href={`/payment/${x.id}`} title={x.number ? `${x.number} · ${x.partyName}` : x.partyName} sub={`${shortDate(x.date)} · ${x.mode}${x.reference ? ` · ${x.reference}` : ""}`} right={rupees(x.amount)} rightSub={x.status === "cancelled" ? "Cancelled" : undefined} />)}</>
      )}</Async>
    </Screen>
  );
}
