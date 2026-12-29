import { useState } from "react";
import type { HsnSummary } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { friendlyError } from "../../lib/errors";
import { inr, rupees, todayIso } from "../../lib/format";
import { useLoad, useSlice } from "../../lib/hooks";
import { ListScreen, Stats } from "../../lib/list";
import { saveCsv } from "../../lib/save-file";
import { GST_PAGE } from "../../lib/pages";
import { MonthStepper } from "../../lib/staff-ui";
import { Note, Row } from "../../lib/ui";

/** Goods sold in a month by HSN code. */
export default function Hsn() {
  const [month, setMonth] = useState(todayIso().slice(0, 7)), [q, setQ] = useState(""), [only, setOnly] = useState<"all" | "missing">("all"), [err, setErr] = useState("");
  const load = useLoad(() => api.get<HsnSummary>("/reports/hsn-summary", { month }), [month]), h = load.data, x = h?.totals;
  const missing = (h?.rows ?? []).filter((r) => !r.hsn).length, at = missing ? only : "all", w = q.trim().toLowerCase();
  const { rows, pages } = useSlice((h?.rows ?? []).filter((r) => (at === "all" || !r.hsn) && (!w || `${r.hsn} ${r.description}`.toLowerCase().includes(w))), [month, at, w], GST_PAGE);
  const send = async () => {
    if (!h || !x) return;
    setErr("");
    try { await saveCsv(`HSN-${month}.csv`, [["HSN", "Description", "UQC", "Quantity", "Rate %", "Taxable value", "IGST", "CGST", "SGST"], ...h.rows.map((r) => [r.hsn, r.description, r.uqc, r.qty, r.rate, r.taxable, r.igst, r.cgst, r.sgst]), ["Total", "", "", "", "", x.taxable, x.igst, x.cgst, x.sgst]]); } catch (e) { setErr(friendlyError(e)); }
  };
  return (
    <ListScreen numbered title="HSN summary" back="/reports" load={load} pages={pages} noun={["HSN line", "HSN lines"]} tabs={<MonthStepper month={month} onChange={setMonth} max={todayIso().slice(0, 7)} />}
      add={h?.rows.length ? { label: "Send as Excel file (CSV)", short: { text: "Send", icon: "share" }, onPress: () => void send() } : undefined}
      search={{ value: q, onChange: setQ, placeholder: "Search HSN or goods" }}
      chips={missing ? { value: at, onChange: setOnly, items: [{ value: "all", label: "All" }, { value: "missing", label: `HSN missing (${missing})` }] } : undefined}
      summary={<>
        {err ? <Note bad>{err}</Note> : null}
        {x && h.rows.length ? <Stats items={[{ label: "Taxable value", value: rupees(x.taxable) }, { label: "Tax", value: rupees(x.igst + x.cgst + x.sgst) }]} /> : null}
        {missing ? <Note bad>Open the product and write its HSN code. It then shows here by itself.</Note> : null}
      </>}
      empty={{ narrowed: !!w || at !== "all", title: "No items sold in this month", hint: "Choose another month above." }}>
      {rows.map((r) => <Row key={r.hsn + r.rate + r.uqc} short title={r.hsn ? `HSN ${r.hsn}` : "HSN missing"} sub={[r.description, `${inr(r.qty)} ${r.uqc}`, `${r.rate}%`].filter(Boolean).reverse().join(" · ")} right={rupees(r.taxable)} rightSub={`Tax ${rupees(r.igst + r.cgst + r.sgst)}`} />)}
    </ListScreen>
  );
}
