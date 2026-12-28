import { useState } from "react";
import type { SalesDocPage } from "@dhagabook/shared";
import { api } from "./client";
import { rupees, shortDate } from "./format";
import { useDebounced, useLoad } from "./hooks";
import { SearchBar } from "./ui-items";
import { Async, Empty, Note, Row, Screen } from "./ui";

/** The first step of a return: the bill it is against. The newest bills show at once; the search stays in place. */
export function BillFind({ title, back, side, error, onPick }: { title: string; back: string; side: "sales" | "purchase"; error: string; onPick: (id: string) => void }) {
  const [q, setQ] = useState(""), dq = useDebounced(q.trim());
  const load = useLoad(() => api.get<SalesDocPage>(`/${side}/docs`, { kind: side === "sales" ? "invoice" : "bill", book: side === "sales" ? "gst" : undefined, q: dq || undefined, limit: 30 }).then((p) => p.items.filter((d) => d.status !== "cancelled" && d.status !== "draft")), [side, dq]);
  return (
    <Screen title={title} back={back} top={<SearchBar value={q} onChange={setQ} placeholder={side === "sales" ? "Bill number or customer" : "Bill number or supplier"} />}>
      {error ? <Note bad>{error}</Note> : null}
      <Note>Choose the bill the goods are going back on.</Note>
      <Async load={load}>{(rows) => rows.length === 0 ? <Empty title={dq ? "No bill matches" : "No bills yet"} /> : <>{rows.map((d) => <Row key={d.id} title={d.partyName} sub={`${d.number} · ${shortDate(d.date, true)}`} right={rupees(d.total)} onPress={() => onPick(d.id)} />)}</>}</Async>
    </Screen>
  );
}
