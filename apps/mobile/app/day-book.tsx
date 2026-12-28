import { useState } from "react";
import { View } from "react-native";
import type { DayEntries } from "@dhagabook/shared";
import { api } from "../lib/client";
import { useLoad, useSlice } from "../lib/hooks";
import { ListScreen } from "../lib/list";
import { dayView, DAY_TYPES } from "../lib/ledger-logic";
import { rupees, shortDate, todayIso } from "../lib/format";
import { Row, Txt, t } from "../lib/ui";
import { DateField } from "../lib/ui-forms";

/** Money received, paid and moved, in time order (web: Day book). */
export default function DayBook() {
  const [from, setFrom] = useState(todayIso());
  const [to, setTo] = useState(todayIso());
  const [type, setType] = useState("");
  const [q, setQ] = useState("");
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to) && from <= to;
  const load = useLoad(() => (valid ? api.get<DayEntries>("/reports/day-book", { from, to }) : Promise.resolve({ rows: [], totalIn: 0, totalOut: 0 } as DayEntries)), [from, to, valid]);
  const range = from !== to, v = dayView(load.data?.rows ?? [], type, q);
  const { rows, pages } = useSlice(v.shown, [from, to, type, q.trim()]);
  return (
    <ListScreen title="Day book" load={load} pages={pages} noun={["entry", "entries"]}
      tabs={<>
        <View style={{ flexDirection: "row", gap: 10 }}>
          <View style={{ flex: 1 }}><DateField label="From" value={from} onChange={setFrom} quick={[0]} /></View>
          <View style={{ flex: 1 }}><DateField label="To" value={to} onChange={setTo} quick={[0]} /></View>
        </View>
        {!valid ? <Txt size={13} tone={t.alert}>From must not be after To.</Txt> : null}
      </>}
      search={{ value: q, onChange: setQ, placeholder: "Search entries" }}
      chips={{ value: type, onChange: setType, items: [{ value: "", label: "All" }, ...DAY_TYPES.map((x) => ({ value: x as string, label: x }))] }}
      summary={load.data ? (
        <View style={{ flexDirection: "row", gap: 8 }}>
          {([["Money in", v.totalIn, t.receive.bg, t.receive.text], ["Money out", v.totalOut, t.pay.bg, t.pay.text], ["Net", v.net, t.primaryTint, t.primary]] as const).map(([l, n, bg, tone]) => (
            <View key={l} style={{ flex: 1, backgroundColor: bg, borderRadius: 14, padding: 10 }}><Txt size={11} weight="600" tone={tone}>{l}</Txt><Txt size={15} weight="700">{rupees(n)}</Txt></View>
          ))}
        </View>
      ) : null}
      empty={{ narrowed: !!type || !!q.trim(), title: range ? "No entries in this period" : "No entries for this day", hint: "Sales and purchase bills are in their own lists." }}>
      {rows.map((r, i) => (
        <Row key={`${pages.page}-${i}`} title={r.ref} sub={`${r.party || r.account} · ${range ? `${shortDate(r.date)} ` : ""}${r.time}`}
          href={(r.type === "Receipt" || r.type === "Payment") && r.docId ? `/payment/${r.docId}` : undefined}
          right={<Txt size={14} weight="700" tone={r.inAmt ? t.receive.text : t.pay.text}>{r.inAmt ? `+ ${rupees(r.inAmt)}` : `- ${rupees(r.outAmt)}`}</Txt>} rightSub={r.type} />
      ))}
    </ListScreen>
  );
}
