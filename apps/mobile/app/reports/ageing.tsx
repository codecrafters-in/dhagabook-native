import { useState } from "react";
import { useLocalSearchParams } from "expo-router";
import type { AgeingRow } from "@dhagabook/shared";
import { useAccess } from "../../lib/access";
import { api } from "../../lib/client";
import { rupees, todayIso } from "../../lib/format";
import { useLoad } from "../../lib/hooks";
import { Books, CsvButton, Stats } from "../../lib/report-ui";
import { Async, Chips, Empty, Row, Screen, Txt, t } from "../../lib/ui";
import { DateBox } from "../../lib/ui-forms";

const PARTS = [["31 to 60 days", "d31_60"], ["61 to 90 days", "d61_90"], ["Over 90 days", "d90"]] as const;
type Only = "all" | "late" | "d90";

/** Who owes you (or whom you owe) and for how long. `?type=payable` for vendors. */
export default function Ageing() {
  const p = useLocalSearchParams<{ type?: string }>(), a = useAccess();
  const [type, setType] = useState<"receivable" | "payable">(p.type === "payable" ? "payable" : "receivable"), [asOf, setAsOf] = useState(todayIso()), [book, setBook] = useState("gst"), [only, setOnly] = useState<Only>("all");
  const load = useLoad(() => api.get<AgeingRow[]>("/reports/ageing", { type, book, asOf }), [type, book, asOf]);
  const sum = (rows: AgeingRow[], k: (r: AgeingRow) => number) => rows.reduce((x, r) => x + k(r), 0);
  return (
    <Screen title={type === "payable" ? "Payable ageing" : "Receivable ageing"} back="/reports" refresh={load}>
      <Chips value={type} onChange={setType} items={[{ value: "receivable", label: "Customers owe you" }, { value: "payable", label: "You owe suppliers" }]} />
      <DateBox label="As on" value={asOf} max={todayIso()} onChange={setAsOf} quick={[{ label: "Today", iso: todayIso() }]} />
      <Books value={book} onChange={setBook} show={a.ch} />
      <Async load={load}>{(all) => {
        const rows = all.filter((r) => only === "all" || (only === "d90" ? r.d90 > 0 : r.total - r.notDue > 0));
        return all.length === 0 ? <Empty title="Nothing outstanding" /> : (
          <>
            <Stats items={[{ label: type === "payable" ? "You owe" : "To receive", value: rupees(sum(all, (r) => r.total)), note: `${all.length} ${all.length === 1 ? "party" : "parties"}`, tone: type === "payable" ? "warn" : "good", wide: true },
              { label: "0 to 30 days", value: rupees(sum(all, (r) => r.notDue + r.d1_30)) }, ...PARTS.map(([label, k]) => ({ label, value: rupees(sum(all, (r) => r[k])), tone: k === "d90" && sum(all, (r) => r[k]) > 0 ? "bad" as const : "plain" as const }))]} />
            <Chips value={only} onChange={setOnly} items={[{ value: "all", label: "All" }, { value: "late", label: "Late" }, { value: "d90", label: "Over 90 days" }]} />
            {rows.length === 0 ? <Empty title="Nobody here" /> : rows.map((r, i) => {
              const late = r.total - r.notDue, bits = [r.d1_30 ? `1 to 30: ${rupees(r.d1_30)}` : "", r.d31_60 ? `31 to 60: ${rupees(r.d31_60)}` : "", r.d61_90 ? `61 to 90: ${rupees(r.d61_90)}` : "", r.d90 ? `Over 90: ${rupees(r.d90)}` : ""].filter(Boolean);
              return <Row key={r.partyId} first={i === 0} href={`/party/${r.partyId}`} title={r.name} sub={bits.length ? `Days late\n${bits.join("\n")}` : "Not late"} right={<><Txt size={15} weight="700">{rupees(r.total)}</Txt>{late > 0 ? <Txt size={12} weight="600" tone={t.alert}>{rupees(late)} late</Txt> : null}</>} />;
            })}
            <CsvButton name={`${type}-ageing-${asOf}.csv`} rows={() => [["Party", "Not yet due", "1 to 30 days late", "31 to 60", "61 to 90", "Over 90", "Total"], ...all.map((r) => [r.name, r.notDue, r.d1_30, r.d31_60, r.d61_90, r.d90, r.total])]} />
          </>
        );
      }}</Async>
    </Screen>
  );
}
