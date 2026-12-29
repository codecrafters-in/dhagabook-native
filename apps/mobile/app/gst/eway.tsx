import { useState } from "react";
import { useLocalSearchParams } from "expo-router";
import type { EWayBillList, EWayBillRow, SalesDocPage } from "@dhagabook/shared";
import { useAccess } from "../../lib/access";
import { api } from "../../lib/client";
import { friendlyError } from "../../lib/errors";
import { rupees, shortDate, todayIso } from "../../lib/format";
import { useDebounced, useLoad, useSlice } from "../../lib/hooks";
import { ListScreen, Stats, countOf } from "../../lib/list";
import { GST_PAGE } from "../../lib/pages";
import { Async, Badge, Field, Note, Row, Txt, go, t } from "../../lib/ui";
import { SheetFrame } from "../../lib/ui-forms";

type Tab = "draft" | "made" | "cancelled" | "all";
const tabOf = (r: EWayBillRow): Tab => (r.status === "draft" ? "draft" : r.status === "cancelled" ? "cancelled" : "made");
const LABEL = { draft: "Pending", made: "Generated", cancelled: "Cancelled" } as const, TONE = { draft: "warn", made: "good", cancelled: "muted" } as const;

/** Every e-way bill: which are still to be made on the portal, which are on the road and which end today. */
export default function Eways() {
  const load = useLoad(() => api.get<EWayBillList>("/e-way-bills")), a = useAccess(), today = todayIso(), d = load.data;
  const [tab, setTab] = useState<Tab>(useLocalSearchParams<{ tab?: string }>().tab === "draft" ? "draft" : "all"), [q, setQ] = useState(""), [add, setAdd] = useState(false), w = q.trim().toLowerCase();
  const found = (d?.rows ?? []).filter((r) => (tab === "all" || tabOf(r) === tab) && (!w || `${r.billNo} ${r.vehicleNo} ${r.invoice} ${r.party}`.toLowerCase().includes(w)));
  const { rows, pages } = useSlice(found, [tab, w], GST_PAGE), waiting = (d?.rows ?? []).filter((r) => r.status === "draft").length;
  return (
    <ListScreen numbered title="e-Way bill" archive="eway" load={load} pages={pages} noun={["e-way bill", "e-way bills"]} add={a.can("sales", "create") ? { label: "New e-way bill", onPress: () => setAdd(true) } : undefined}
      search={{ value: q, onChange: setQ, placeholder: "Search bill, customer or vehicle" }}
      chips={{ value: tab, onChange: setTab, items: [{ value: "all", label: "All" }, { value: "draft", label: "Pending" }, { value: "made", label: "Generated" }, { value: "cancelled", label: "Cancelled" }] }}
      summary={d && d.rows.length ? <Stats items={[{ label: "Pending", value: String(waiting), note: "To make on the portal", tone: waiting ? t.pay.text : undefined }, { label: "Ends today", value: String(d.endingToday), note: "Extend or deliver", tone: d.endingToday ? t.alert : undefined }]} /> : null}
      empty={{ narrowed: !!w || tab !== "all", title: "No e-way bills yet", hint: "Press Add and choose the sale bill it is for." }}
      sheets={<NewEway visible={add} taken={(d?.rows ?? []).filter((r) => r.status !== "cancelled").map((r) => r.docId)} onClose={() => setAdd(false)} />}>
      {rows.map((r) => {
        const st = tabOf(r) as keyof typeof LABEL, ends = r.status === "active" && !!r.validTill?.startsWith(today);
        return <Row key={r.id} short href={`/sales/eway/${r.id}`} title={r.party} sub={[r.invoice, st === "made" && r.validTill ? `till ${shortDate(r.validTill)}` : r.vehicleNo || r.toPlace].filter(Boolean).join(" · ")}
          right={<><Txt size={15} weight="700">{rupees(r.total)}</Txt><Badge label={ends ? "Ends today" : LABEL[st]} tone={ends ? "bad" : TONE[st]} /></>} />;
      })}
    </ListScreen>
  );
}

function NewEway({ visible, taken, onClose }: { visible: boolean; taken: string[]; onClose: () => void }) {
  const [q, setQ] = useState(""), dq = useDebounced(q), [err, setErr] = useState("");
  const docs = useLoad(() => (visible ? api.get<SalesDocPage>("/sales/docs", { kind: "invoice", book: "gst", q: dq, limit: 100 }) : Promise.resolve(null)), [visible, dq]);
  const make = async (id: string) => { setErr(""); try { const r = await api.post<{ id: string }>("/e-way-bills", { docId: id }); onClose(); go(`/sales/eway/${r.id}`); } catch (x) { setErr(friendlyError(x)); } };
  return (
    <SheetFrame visible={visible} title="For which bill?" onClose={onClose} top={<Field value={q} onChangeText={setQ} placeholder="Search number or customer" />}>
      {err ? <Note bad>{err}</Note> : null}
      <Async load={docs}>{(p) => { const rows = p.items.filter((d) => d.status === "confirmed" && !taken.includes(d.id)); return rows.length === 0 ? <Note>{!dq && !p.items.length ? "No sale bills yet." : dq ? "No such bill without an e-way bill." : `The latest ${countOf(p.items.length, ["bill", "bills"])} have one already. Search for an older bill.`}</Note> : <>{rows.map((d, i) => <Row key={d.id} first={i === 0} title={d.partyName} sub={`${d.number} · ${shortDate(d.date)}`} right={rupees(d.total)} onPress={() => void make(d.id)} />)}</>; }}</Async>
    </SheetFrame>
  );
}
