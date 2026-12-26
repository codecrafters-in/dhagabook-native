import { useState } from "react";
import { useLocalSearchParams } from "expo-router";
import type { Register } from "@dhagabook/shared";
import { GST_STATES } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { rupees, shortDate } from "../../lib/format";
import { useLoad } from "../../lib/hooks";
import { CsvButton, Stats, useReportFilter } from "../../lib/report-ui";
import { Async, Button, Empty, Row, Screen } from "../../lib/ui";

const KIND: Record<string, string> = { invoice: "Bill", credit_note: "Sale return", bill: "Bill", debit_note: "Purchase return" };
const place = (c: string) => (c ? (GST_STATES[c.slice(0, 2)] ?? c) : "");

/** Invoice by invoice, or vendor bill by bill, with the GST split. `?side=purchase` for vendor bills. */
export default function RegisterReport() {
  const side = useLocalSearchParams<{ side?: string }>().side === "purchase" ? "purchase" : "sales";
  const f = useReportFilter(), [show, setShow] = useState(50);
  const load = useLoad(() => (f.ready ? api.get<Register>("/reports/register", { side, from: f.from, to: f.to, book: f.book }) : Promise.resolve(null)), [side, f.key]);
  return (
    <Screen title={side === "sales" ? "Sales register" : "Purchase register"} back="/reports" refresh={load}>
      {f.bar}
      <Async load={load}>{(r) => {
        const x = r.totals, gst = x.cgst + x.sgst + x.igst;
        return r.rows.length === 0 ? <Empty title="Nothing in this period" hint="Choose another period above." /> : (
          <>
            <Stats items={[{ label: "Total", value: rupees(x.total), note: `${r.rows.length} documents, ${side === "sales" ? "credit" : "debit"} notes taken off`, tone: "good", wide: true }, { label: "Taxable value", value: rupees(x.taxable) }, { label: "GST", value: rupees(gst), note: x.igst && !x.cgst ? "IGST" : `CGST ${rupees(x.cgst)}\nSGST ${rupees(x.sgst)}${x.igst ? `\nIGST ${rupees(x.igst)}` : ""}` }]} />
            {r.rows.slice(0, show).map((d, i) => <Row key={d.id} first={i === 0} href={d.kind === "credit_note" ? `/credit-notes/${d.id}` : d.kind === "debit_note" ? "/purchase/debit-notes" : d.kind === "bill" ? `/purchase/${d.id}` : `/invoice/${d.id}`}
              title={d.party} sub={`${d.kind.endsWith("note") ? `${KIND[d.kind]} ` : ""}${d.number} · ${shortDate(d.date)}${d.gstin ? `\n${d.gstin}` : ""}`} right={rupees(d.total)} rightSub={`GST ${rupees(d.cgst + d.sgst + d.igst)}`} />)}
            {r.rows.length > show ? <Button kind="ghost" label={`Show more (${r.rows.length - show} left)`} onPress={() => setShow(show + 100)} /> : null}
            <CsvButton name={`${side}-register-${r.from}-to-${r.to}.csv`} rows={() => [["Type", "Number", "Date", side === "sales" ? "Customer" : "Supplier", "GSTIN", "Place of supply", ...(side === "purchase" ? ["Supplier bill no"] : []), "Taxable value", "CGST", "SGST", "IGST", "Total"],
              ...r.rows.map((d) => [KIND[d.kind], d.number, d.date, d.party, d.gstin, place(d.place), ...(side === "purchase" ? [d.vendorBillNo] : []), d.taxable, d.cgst, d.sgst, d.igst, d.total]), ["", "", "", "Total", "", "", ...(side === "purchase" ? [""] : []), x.taxable, x.cgst, x.sgst, x.igst, x.total]]} />
          </>
        );
      }}</Async>
    </Screen>
  );
}
