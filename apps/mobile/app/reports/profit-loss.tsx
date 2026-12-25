import type { ProfitLoss } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { rupees } from "../../lib/format";
import { useLoad } from "../../lib/hooks";
import { CsvButton, pct, Stats, Sum, useReportFilter } from "../../lib/report-ui";
import { Async, Card, Note, Screen, t } from "../../lib/ui";

export default function ProfitLossReport() {
  const f = useReportFilter();
  const load = useLoad(() => (f.ready ? api.get<ProfitLoss>("/reports/profit-loss", { from: f.from, to: f.to, book: f.book }) : Promise.resolve(null)), [f.key]);
  return (
    <Screen title="Profit and loss" back="/reports" refresh={load}>
      {f.bar}
      <Async load={load}>{(p) => (
        <>
          <Stats items={[{ label: p.net >= 0 ? "Net profit" : "Net loss", value: rupees(Math.abs(p.net)), note: "after expenses", tone: p.net >= 0 ? "good" : "bad", wide: true }, { label: "Sales", value: rupees(p.sales), note: "before GST" }, { label: "Gross profit", value: rupees(p.grossProfit), note: p.sales > 0 ? `${pct(p.grossProfit, p.sales)}% of sales` : "no sales" }]} />
          <Card title="How it adds up">
            <Sum label="Sales (invoices less credit notes)" value={rupees(p.sales)} />
            <Sum label="Cost of goods sold" value={`- ${rupees(p.cogs)}`} />
            <Sum bold label="Gross profit" value={rupees(p.grossProfit)} />
            {p.expenses.map((e) => <Sum key={e.category} label={e.category} value={`- ${rupees(e.amount)}`} />)}
            <Sum label="Total expenses" value={`- ${rupees(p.expensesTotal)}`} />
            <Sum bold label={p.net >= 0 ? "Net profit" : "Net loss"} value={rupees(p.net)} tone={p.net >= 0 ? t.receive.text : t.alert} />
          </Card>
          <Note>Cost of goods sold uses the present purchase cost of each design, so it is an estimate. Set the cost on the product for a closer figure.</Note>
          <CsvButton name={`profit-loss-${p.from}-to-${p.to}.csv`} rows={() => [["Particulars", "Amount"], ["Sales (before GST)", p.sales], ["Cost of goods sold", -p.cogs], ["Gross profit", p.grossProfit], ...p.expenses.map((e) => [e.category, -e.amount]), ["Total expenses", -p.expensesTotal], [p.net >= 0 ? "Net profit" : "Net loss", p.net]]} />
        </>
      )}</Async>
    </Screen>
  );
}
