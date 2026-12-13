import { useState } from "react";
import type { ExpenseReport, PaymentItem } from "@dhagabook/shared";
import { api } from "../lib/client";
import { useDebounced, useLoad } from "../lib/hooks";
import { rupees, shortDate, todayIso } from "../lib/format";
import { Async, Chips, Empty, Field, Row, Screen } from "../lib/ui";

type Tab = "receipt" | "payment" | "expense";
const FAB = { receipt: { label: "Receive payment", href: "/payment" }, payment: { label: "Pay vendor", href: "/payment?kind=payment" }, expense: { label: "Add expense", href: "/expense/new" } } as const;

/** Money in, money out and expenses in one simple list. */
export default function Payments() {
  const [tab, setTab] = useState<Tab>("receipt");
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const list = useLoad(async () => {
    if (tab === "expense") return { pay: [] as PaymentItem[], exp: (await api.get<ExpenseReport>("/expenses-report", { from: "2020-01-01", to: todayIso(), q: dq })).items };
    const r = await api.get<{ items: PaymentItem[] }>("/payments", { kind: tab, q: dq, limit: 50 });
    return { pay: r.items, exp: [] };
  }, [tab, dq]);
  return (
    <Screen title="Money" back="/menu" fab={FAB[tab]} refresh={list}>
      <Chips value={tab} onChange={setTab} items={[{ value: "receipt", label: "Received" }, { value: "payment", label: "Paid" }, { value: "expense", label: "Expenses" }]} />
      <Field value={q} onChangeText={setQ} placeholder={tab === "expense" ? "Search expenses" : "Search party"} returnKeyType="search" />
      <Async load={list}>{({ pay, exp }) => tab === "expense" ? (exp.length === 0 ? <Empty title="No expenses" hint="Add your first expense." action={FAB.expense} /> : (
        <>{exp.map((e, i) => <Row key={e.id} first={i === 0} href={`/expense/${e.id}`} title={e.category} sub={`${shortDate(e.date)} · ${e.paidTo || e.mode}`} right={rupees(e.amount)} rightSub={e.accountName} />)}</>
      )) : pay.length === 0 ? <Empty title={tab === "receipt" ? "No payments received" : "No payments made"} hint="Nothing here yet." action={FAB[tab]} /> : (
        <>{pay.map((x, i) => <Row key={x.id} first={i === 0} href={`/payment/${x.id}`} title={x.partyName} sub={`${shortDate(x.date)} · ${x.mode}${x.number ? ` · ${x.number}` : ""}`} right={rupees(x.amount)} rightSub={x.status === "cancelled" ? "Cancelled" : undefined} />)}</>
      )}</Async>
    </Screen>
  );
}
