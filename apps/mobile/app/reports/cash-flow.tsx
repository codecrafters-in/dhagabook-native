import type { CashFlow, CashFlowLine } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { rupees } from "../../lib/format";
import { useLoad } from "../../lib/hooks";
import { CsvButton, Stats, Sum, useReportFilter } from "../../lib/report-ui";
import { Async, Card, Note, Screen } from "../../lib/ui";

export default function CashFlowReport() {
  const f = useReportFilter();
  const load = useLoad(() => (f.ready ? api.get<CashFlow>("/reports/cash-flow", { from: f.from, to: f.to, book: f.book }) : Promise.resolve(null)), [f.key]);
  const part = (title: string, lines: CashFlowLine[], label: string, total: number) => <Card title={title}>{lines.map((l) => <Sum key={l.label} label={l.label} value={rupees(l.amount)} />)}<Sum bold label={label} value={rupees(total)} /></Card>;
  return (
    <Screen title="Cash flow" back="/reports" refresh={load}>
      {f.bar}
      <Async load={load}>{(c) => (
        <>
          <Stats items={[{ label: "Closing balance", value: rupees(c.closing), note: c.ledgerBalance === null ? "cash and bank" : `Account balances today ${rupees(c.ledgerBalance)}${Math.abs(c.ledgerBalance - c.closing) < 0.005 ? "" : " (does not match)"}`, tone: "good", wide: true }, { label: "Opening balance", value: rupees(c.opening) }, { label: "Came in, less went out", value: rupees(c.net), tone: c.net < 0 ? "warn" : "plain" }]} />
          {part("Operating", c.operating, "Net cash from operations", c.operatingTotal)}
          {part("Investing", c.investing, "Net cash from investing", c.investingTotal)}
          {part("Financing", c.financing, "Net cash from financing", c.financingTotal)}
          <Note>Only money in and out of the cash and bank accounts. Capital, loans and GST paid to the government are not kept in these accounts, so they are not here.</Note>
          <CsvButton name={`cash-flow-${c.from}-to-${c.to}.csv`} rows={() => [["Particulars", "Amount"], ["Opening balance", c.opening], ...[...c.operating, ...c.investing, ...c.financing].map((l) => [l.label, l.amount]), ["Closing balance", c.closing]]} />
        </>
      )}</Async>
    </Screen>
  );
}
