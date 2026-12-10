"use client";
import { useEffect, useState } from "react";
import type { ProfitLoss } from "@dhagabook/shared";
import { ApiError, reports } from "../../../lib/api";
import { PERIODS, periodRange } from "../../../lib/dates";
import { Btn, Card, Kpi, PageHead, Sel, SkelBlock } from "../../../components/ds";
import { rs } from "../../../components/sales-bits";
import { RSheet } from "../../../components/rsheet";
import { longDate } from "../../parties/_c/fmt";
import { useSession } from "../../session";

export default function ProfitLossPage() {
  const s = useSession();
  const [per, setPer] = useState("month"), [book, setBook] = useState("gst");
  const [p, setP] = useState<ProfitLoss | null>(null), [error, setError] = useState<string>();
  useEffect(() => { setP(null); const [f, t] = periodRange(per); void reports.profitLoss(s.team.id, f, t, book).then((r) => { setP(r); setError(undefined); }, (e) => setError(e instanceof ApiError ? e.message : "Could not load the report.")); }, [s.team.id, per, book]);
  return (
    <>
      <PageHead title="Profit and loss" sub="Sales less what the goods cost, less expenses" crumbs={[{ href: "/app/reports", label: "Reports" }, { label: "Profit and loss" }]}>
        <Btn kind="secondary" icon="print" onClick={() => window.print()}>Print</Btn>
      </PageHead>
      <div className="pr-filters">
        <Sel aria-label="Period" value={per} onChange={(e) => setPer(e.target.value)}>{PERIODS.map(([id, l]) => <option key={id} value={id}>{l}</option>)}</Sel>
        {s.team.ch && <Sel aria-label="Book" value={book} onChange={(e) => setBook(e.target.value)}><option value="gst">GST</option><option value="ch">CH</option><option value="both">Both</option></Sel>}
      </div>
      {error && <p className="err" role="alert">{error}</p>}
      {!p && !error && <SkelBlock lines={6} />}
      {p && (
        <>
          <RSheet company={s.team.name} title="Profit and loss" period={`${longDate(p.from)} to ${longDate(p.to)}${s.team.ch ? ` · Book: ${book === "both" ? "GST and CH" : book.toUpperCase()}` : ""}`} head={[{ label: "Particulars" }, { label: "Amount", right: true }]}
            rows={[["Sales (invoices less credit notes, before GST)", rs(p.sales)], ["Cost of goods sold", `- ${rs(p.cogs)}`], ["Gross profit", rs(p.grossProfit)], ...p.expenses.map((e) => [`Expense: ${e.category}`, `- ${rs(e.amount)}`]), ["Total expenses", `- ${rs(p.expensesTotal)}`]]}
            foot={[p.net >= 0 ? "Net profit" : "Net loss", rs(p.net)]}><p className="rs-note">Cost of goods sold uses each design's current purchase cost, so it is an estimate.</p></RSheet>
          <div className="rs-hide"><div className="kpis">
            <Kpi tone="blue" label="Sales" value={rs(p.sales)} note="before GST" />
            <Kpi tone="orange" label="Gross profit" value={rs(p.grossProfit)} note={p.sales > 0 ? `${Math.round((p.grossProfit / p.sales) * 100)}% of sales` : "no sales"} />
            <Kpi tone={p.net >= 0 ? "green" : "red"} label={p.net >= 0 ? "Net profit" : "Net loss"} value={rs(Math.abs(p.net))} note="after expenses" />
          </div>
          <Card title="How it adds up">
            <div className="sl-rows">
              <div className="tr"><span>Sales (invoices less credit notes)</span><strong>{rs(p.sales)}</strong></div>
              <div className="tr"><span>Cost of goods sold</span><strong>- {rs(p.cogs)}</strong></div>
              <div className="tr"><span><b>Gross profit</b></span><strong>{rs(p.grossProfit)}</strong></div>
              {p.expenses.map((e) => <div className="tr" key={e.category}><span>{e.category}</span><strong>- {rs(e.amount)}</strong></div>)}
              <div className="tr"><span>Total expenses</span><strong>- {rs(p.expensesTotal)}</strong></div>
              <div className="tr"><span><b>{p.net >= 0 ? "Net profit" : "Net loss"}</b></span><strong data-testid="net">{rs(p.net)}</strong></div>
            </div>
            <p className="hint">Cost of goods sold uses each design's current purchase cost, so it is an estimate. Set costs on the product page for a closer figure.</p>
          </Card></div>
        </>
      )}
    </>
  );
}
