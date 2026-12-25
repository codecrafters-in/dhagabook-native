import { useState } from "react";
import type { StockByCategory } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { rupees, todayIso } from "../../lib/format";
import { useLoad } from "../../lib/hooks";
import { CsvButton, qtyText, Stats, sumByUnit, unitShort } from "../../lib/report-ui";
import { Async, Empty, Row, Screen } from "../../lib/ui";
import { Select } from "../../lib/ui-forms";

/** Stock on hand by category: how much, what it is worth and how many days it lasts at the present speed of sale. */
export default function StockReport() {
  const [g, setG] = useState("");
  const gs = useLoad(() => api.get<{ id: string; name: string; archived?: boolean }[]>("/masters/godowns").catch(() => []));
  const load = useLoad(() => api.get<StockByCategory[]>("/reports/stock-by-category", { godownId: g || undefined }), [g]);
  const u = (r: StockByCategory) => unitShort(r.unit, r.unitCode);
  return (
    <Screen title="Stock summary" back="/reports" refresh={load}>
      {(gs.data?.length ?? 0) > 1 ? <Select value={g} onChange={setG} placeholder="All godowns" allowEmpty emptyLabel="All godowns" options={(gs.data ?? []).filter((x) => !x.archived).map((x) => ({ value: x.id, label: x.name }))} /> : null}
      <Async load={load}>{(rows) => rows.length === 0 ? <Empty title="No stock yet" /> : (
        <>
          <Stats items={[{ label: "Stock value", value: rupees(rows.reduce((a, r) => a + r.value, 0)), note: "at cost, as on today", tone: "good", wide: true }, { label: "On hand", value: sumByUnit(rows.map((r) => ({ ...r, qty: r.onHand }))) }, { label: "Sold in 30 days", value: sumByUnit(rows.map((r) => ({ ...r, qty: r.sold30 }))) }]} />
          {rows.map((r, i) => <Row key={r.category} first={i === 0} title={r.category} sub={`${qtyText(r.onHand, u(r))} on hand\nSold ${qtyText(r.sold30, u(r))} in 30 days${r.days != null ? ` · lasts ${r.days} days` : ""}`} right={rupees(r.value)} />)}
          <CsvButton name={`stock-summary-${todayIso()}.csv`} rows={() => [["Category", "On hand", "Unit", "Value", "Sold last 30 days", "Days of stock"], ...rows.map((r) => [r.category, r.onHand, u(r), r.value, r.sold30, r.days])]} />
        </>
      )}</Async>
    </Screen>
  );
}
