import { useState } from "react";
import { fmtQty, type Itc04Row } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { useLoad } from "../../lib/hooks";
import { rupees, todayIso } from "../../lib/format";
import { DateField } from "../../lib/ui-forms";
import { Async, Card, Empty, Row, Screen } from "../../lib/ui";

/** Goods sent to job workers, what came back, what is still with them, with charge, GST and TDS (ITC-04 figures). */
export default function Itc04() {
  const now = new Date();
  const q0 = new Date(now.getFullYear(), Math.floor(now.getMonth() / 3) * 3, 1);
  const [from, setFrom] = useState(todayIso(q0));
  const [to, setTo] = useState(todayIso(now));
  const load = useLoad(() => api.get<Itc04Row[]>("/job-works/itc04", { from, to }), [from, to]);
  return (
    <Screen title="ITC-04 report" back="/jobwork" refresh={load}>
      <DateField label="Sent from" value={from} onChange={setFrom} quick={[]} />
      <DateField label="Sent to" value={to} onChange={setTo} quick={[0]} />
      <Async load={load}>{(rows) => rows.length === 0 ? <Empty title="No goods sent to job workers in this period" /> : (
        <Card title="Goods with job workers">
          {rows.map((r, i) => <Row key={r.id} first={i === 0} title={`${r.number} · ${r.party}`} sub={`${r.gstin || "No GSTIN"} · HSN ${r.hsn || "-"} · Sent ${fmtQty(r.sent)} ${r.unit}, received ${fmtQty(r.received)}, returned ${fmtQty(r.returned)}, wastage ${fmtQty(r.wastage)}, with party ${fmtQty(r.balance)}${r.overYear ? " (over 1 year)" : ""} · GST ${rupees(r.gst)} · TDS ${rupees(r.tds)}`} right={rupees(r.charge)} rightSub="charge" />)}
          <Row title="Total job charge" right={rupees(rows.reduce((a, r) => a + r.charge, 0))} />
        </Card>
      )}</Async>
    </Screen>
  );
}
