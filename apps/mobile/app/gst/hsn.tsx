import { useState } from "react";
import type { HsnSummary } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { rupees, todayIso } from "../../lib/format";
import { useLoad } from "../../lib/hooks";
import { CsvButton, Stats } from "../../lib/report-ui";
import { MonthStepper } from "../../lib/staff-ui";
import { Async, Empty, Note, Row, Screen } from "../../lib/ui";

/** Goods sold in a month by HSN code. */
export default function Hsn() {
  const [month, setMonth] = useState(todayIso().slice(0, 7));
  const load = useLoad(() => api.get<HsnSummary>("/reports/hsn-summary", { month }), [month]);
  return (
    <Screen title="HSN summary" back="/reports" refresh={load}>
      <MonthStepper month={month} onChange={setMonth} max={todayIso().slice(0, 7)} />
      <Async load={load}>{(h) => {
        const x = h.totals, missing = h.rows.filter((r) => !r.hsn).length;
        return h.rows.length === 0 ? <Empty title="No items sold in this month" /> : (
          <>
            <Stats items={[{ label: "Taxable value", value: rupees(x.taxable), note: `${h.rows.length} HSN lines`, tone: "good", wide: true }, { label: "Tax", value: rupees(x.igst + x.cgst + x.sgst) }, { label: "Without HSN", value: missing, note: missing ? "add before filing" : "all set", tone: missing ? "warn" : "plain" }]} />
            {missing ? <Note bad>Open the product and write its HSN code. It then shows here by itself.</Note> : null}
            {h.rows.map((r, i) => <Row key={r.hsn + r.rate + r.uqc} first={i === 0} title={r.hsn || "HSN missing"} sub={`${r.description}\n${r.qty} ${r.uqc} · ${r.rate}%`} right={rupees(r.taxable)} rightSub={`Tax ${rupees(r.igst + r.cgst + r.sgst)}`} />)}
            <CsvButton name={`HSN-${month}.csv`} rows={() => [["HSN", "Description", "UQC", "Quantity", "Rate %", "Taxable value", "IGST", "CGST", "SGST"], ...h.rows.map((r) => [r.hsn, r.description, r.uqc, r.qty, r.rate, r.taxable, r.igst, r.cgst, r.sgst]), ["Total", "", "", "", "", x.taxable, x.igst, x.cgst, x.sgst]]} />
          </>
        );
      }}</Async>
    </Screen>
  );
}
