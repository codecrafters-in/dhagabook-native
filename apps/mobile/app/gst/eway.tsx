import { ArchiveFold } from "../../lib/archive-list";
import { useState } from "react";
import { useLocalSearchParams } from "expo-router";
import type { EWayBillList, EWayBillRow, SalesDocPage } from "@dhagabook/shared";
import { useAccess } from "../../lib/access";
import { api } from "../../lib/client";
import { friendlyError } from "../../lib/errors";
import { rupees, shortDate, todayIso } from "../../lib/format";
import { useDebounced, useLoad } from "../../lib/hooks";
import { Stats } from "../../lib/report-ui";
import { Async, Badge, Button, Chips, Empty, Field, Note, Row, Screen, Txt, go } from "../../lib/ui";
import { SheetFrame } from "../../lib/ui-forms";

type Tab = "draft" | "made" | "cancelled" | "all";
const tabOf = (r: EWayBillRow): Tab => (r.status === "draft" ? "draft" : r.status === "cancelled" ? "cancelled" : "made");

/** Every e-way bill: which are still to be made on the portal, which are on the road and which end today. */
export default function Eways() {
  const load = useLoad(() => api.get<EWayBillList>("/e-way-bills")), a = useAccess(), today = todayIso();
  const [tab, setTab] = useState<Tab>(useLocalSearchParams<{ tab?: string }>().tab === "draft" ? "draft" : "all"), [q, setQ] = useState(""), [add, setAdd] = useState(false), w = q.trim().toLowerCase();
  return (
    <Screen title="e-Way bill" refresh={load} top={<>
      <Field value={q} onChangeText={setQ} placeholder="Search bill or vehicle" returnKeyType="search" />
      <Chips value={tab} onChange={setTab} items={[{ value: "all", label: "All" }, { value: "draft", label: "Pending" }, { value: "made", label: "Generated" }, { value: "cancelled", label: "Cancelled" }]} />
    </>}>
      <Async load={load}>{(d) => {
        const rows = d.rows.filter((r) => (tab === "all" || tabOf(r) === tab) && (!w || `${r.billNo} ${r.vehicleNo} ${r.invoice} ${r.party}`.toLowerCase().includes(w)));
        return (
          <>
            <Stats items={[{ label: "Pending", value: d.rows.filter((r) => r.status === "draft").length, note: "to make on the portal", tone: "warn" }, { label: "Ends today", value: d.endingToday, note: "extend or deliver", tone: d.endingToday ? "bad" : "plain" }]} />
            {a.can("sales", "edit") ? <Button label="New e-way bill" onPress={() => setAdd(true)} /> : null}
            {rows.length === 0 ? <Empty title="No e-way bill here" hint="Make one from a sale bill." /> : rows.map((r, i) => {
              const ends = r.status === "active" && !!r.validTill?.startsWith(today);
              return <Row key={r.id} first={i === 0} href={`/sales/eway/${r.id}`} title={r.party} sub={`${r.invoice}${r.billNo ? ` · ${r.billNo}` : ""}\n${[r.vehicleNo, r.toPlace, r.validTill ? `till ${shortDate(r.validTill)}` : ""].filter(Boolean).join(" · ") || "Transport not written yet"}`}
                right={<><Txt size={14} weight="700">{rupees(r.total)}</Txt><Badge label={ends ? "Ends today" : tabOf(r) === "draft" ? "Pending" : tabOf(r) === "cancelled" ? "Cancelled" : "Generated"} tone={ends ? "bad" : tabOf(r) === "draft" ? "warn" : tabOf(r) === "cancelled" ? "muted" : "good"} /></>} />;
            })}
            <NewEway visible={add} taken={d.rows.filter((r) => r.status !== "cancelled").map((r) => r.docId)} onClose={() => setAdd(false)} />
          </>
        );
      }}</Async>
      <ArchiveFold kinds="eway" onChange={load.reload} />
    </Screen>
  );
}

function NewEway({ visible, taken, onClose }: { visible: boolean; taken: string[]; onClose: () => void }) {
  const [q, setQ] = useState(""), dq = useDebounced(q), [err, setErr] = useState("");
  const docs = useLoad(() => (visible ? api.get<SalesDocPage>("/sales/docs", { kind: "invoice", book: "gst", q: dq, limit: 30 }) : Promise.resolve(null)), [visible, dq]);
  const make = async (id: string) => { setErr(""); try { const r = await api.post<{ id: string }>("/e-way-bills", { docId: id }); onClose(); go(`/sales/eway/${r.id}`); } catch (x) { setErr(friendlyError(x)); } };
  return (
    <SheetFrame visible={visible} title="For which bill?" onClose={onClose} top={<Field value={q} onChangeText={setQ} placeholder="Search number or customer" />}>
      {err ? <Note bad>{err}</Note> : null}
      <Async load={docs}>{(p) => { const rows = p.items.filter((d) => d.status === "confirmed" && !taken.includes(d.id)); return rows.length === 0 ? <Note>Every bill already has an e-way bill.</Note> : <>{rows.map((d, i) => <Row key={d.id} first={i === 0} title={d.partyName} sub={`${d.number} · ${shortDate(d.date)}`} right={rupees(d.total)} onPress={() => void make(d.id)} />)}</>; }}</Async>
    </SheetFrame>
  );
}
