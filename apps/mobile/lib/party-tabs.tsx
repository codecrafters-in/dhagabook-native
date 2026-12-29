import { useState, type ReactNode } from "react";
import { View } from "react-native";
import type { FollowupRow, ItemBought, JobWorkRow, LedgerRow, PartyDetail, PaymentItem, SalesDocItem, SalesDocPage } from "@dhagabook/shared";
import { fmtQty } from "@dhagabook/shared";
import { useAccess } from "./access";
import { api } from "./client";
import { friendlyError } from "./errors";
import { docChip } from "./forms";
import { inr, rupees, shortDate, todayIso } from "./format";
import { useLoad, usePages, useSlice, type Loaded } from "./hooks";
import { Pager, Segments } from "./list";
import { PAGE } from "./pages";
import { PartyPlaces } from "./party-places";
import { ledgerEntry, ledgerHref } from "./party-logic";
import { BillRow } from "./purchase-bits";
import { DocRow } from "./ui-sales";
import { Async, Badge, Button, Chips, Field, Note, Row, Txt, go, t } from "./ui";

type Tab = "details" | "ledger" | "invoices" | "bills" | "payments" | "orders" | "items" | "followups" | "notes" | "shipments" | "places" | "jobwork";
const Nothing = ({ children }: { children: ReactNode }) => <View style={{ paddingVertical: 18, alignItems: "center" }}><Txt size={13} tone={t.muted} style={{ textAlign: "center" }}>{children}</Txt></View>;

/** Everything done with one party: the same parts as the web party page. */
export function PartyTabs({ p, vendor, ledger, book, setBook, reload, details }: { /** Address, tax, old bills and files. */ details: ReactNode; p: PartyDetail; vendor: boolean; ledger: Loaded<{ rows: LedgerRow[]; closing: number }>; book: "gst" | "ch"; setBook: (b: "gst" | "ch") => void; reload: () => void }) {
  const may = useAccess(), [tab, setTab] = useState<Tab>("ledger");
  const cust = p.kinds.includes("customer"), vend = p.kinds.includes("vendor"), sales = may.can("sales", "view");
  const tabs: [Tab, string, boolean][] = [
    ["ledger", "Ledger", may.can("payments", "view")], ["invoices", cust && vend ? "Sale bills" : "Bills", cust && sales], ["bills", cust && vend ? "Purchase bills" : "Bills", vend && may.can("purchase", "view")], ["payments", "Payments", may.can("payments", "view")],
    ["details", "Details", true], ["orders", "Orders and estimates", cust && sales], ["items", "Items bought", cust], ["shipments", "Shipments", p.kinds.includes("transporter") && sales], ["places", "Addresses", true],
    ["followups", "Follow-ups", may.can("crm", "view")], ["notes", "Notes", true], ["jobwork", "Job work", may.mods.production && may.can("production", "view")],
  ];
  const shown = tabs.filter(([, , on]) => on), at = shown.some(([id]) => id === tab) ? tab : shown[0]![0];
  return (
    <View style={{ gap: 12 }}>
      <View style={{ marginHorizontal: -16 }}><Chips<Tab> inset={16} value={at} onChange={setTab} items={shown.map(([value, label]) => ({ value, label }))} /></View>
      {at === "details" ? details : at === "ledger" ? (
        <>
          {may.ch ? <Segments value={book} onChange={setBook} items={[{ value: "gst", label: "GST" }, { value: "ch", label: "CH" }]} /> : null}
          <Async load={ledger}>{(l) => <Ledger rows={l.rows} vendor={vendor} />}</Async>
        </>
      ) : at === "invoices" ? <Docs key="i" id={p.id} kinds={["invoice"]} none="No bills yet." /> : at === "orders" ? <Docs key="o" id={p.id} kinds={["order", "quotation"]} none="No orders or estimates yet." />
        : at === "bills" ? <Bills id={p.id} /> : at === "payments" ? <Payments id={p.id} /> : at === "items" ? <Items id={p.id} /> : at === "shipments" ? <Shipments id={p.id} />
        : at === "places" ? <PartyPlaces id={p.id} /> : at === "followups" ? <Followups p={p} /> : at === "notes" ? <Notes p={p} canEdit={may.can("parties", "edit")} reload={reload} /> : <Jobs id={p.id} />}
    </View>
  );
}

/** Newest first, with the balance after each entry. */
function Ledger({ rows, vendor }: { rows: LedgerRow[]; vendor: boolean }) {
  const { rows: shown, pages } = useSlice([...rows].reverse(), [vendor], 10);
  if (!rows.length) return <Nothing>No entries yet.</Nothing>;
  return (
    <>
      {shown.map((r, i) => {
        const billed = vendor ? r.credit : r.debit, href = ledgerHref(r);
        return <Row key={`${pages.page}-${i}`} title={ledgerEntry(r)} sub={`${shortDate(r.date, true)} · ${billed ? (vendor ? "Bill" : "Billed") : vendor ? "Paid" : "Received"}`} href={href}
          right={<Txt size={14} weight="700" tone={billed ? t.ink : t.receive.text}>{billed ? rupees(billed) : `- ${rupees(vendor ? r.debit : r.credit)}`}</Txt>} rightSub={`Balance ${rupees(vendor ? -r.balance : r.balance)}`} />;
      })}
      <Pager pages={pages} />
    </>
  );
}

function DocLine({ d }: { d: SalesDocItem }) {
  const c = docChip(d, todayIso()), kind = d.kind === "order" ? "Order " : d.kind === "quotation" ? "Estimate " : "";
  return <DocRow number={d.number || "Draft"} party={`${kind}${d.number || "Draft"}`} amount={rupees(d.total)} badge={c.label} tone={c.tone} plain
    sub={[shortDate(d.date, true), d.outstanding > 0 && d.status !== "cancelled" ? `${rupees(d.outstanding)} left${d.dueDate ? `, due ${shortDate(d.dueDate)}` : ""}` : ""].filter(Boolean).join(" · ")} onPress={() => go(`/invoice/${d.id}`)} />;
}
function Docs({ id, kinds, none }: { id: string; kinds: ("invoice" | "order" | "quotation")[]; none: string }) {
  const [kind, setKind] = useState(kinds[0]!);
  const load = usePages((page) => api.get<SalesDocPage>("/sales/docs", { kind, partyId: id, page, limit: PAGE }), [id, kind]);
  return (
    <>
      {kinds.length > 1 ? <Segments value={kind} onChange={setKind} items={[{ value: "order", label: "Orders" }, { value: "quotation", label: "Estimates" }]} /> : null}
      <Async load={load}>{(d) => d.items.length ? <>{d.items.map((x) => <DocLine key={x.id} d={x} />)}<Pager pages={load.pages} /></> : <Nothing>{none}</Nothing>}</Async>
    </>
  );
}
function Bills({ id }: { id: string }) {
  const load = usePages((page) => api.get<SalesDocPage>("/purchase/docs", { kind: "bill", partyId: id, page, limit: PAGE }), [id]);
  return <Async load={load}>{(d) => d.items.length ? <>{d.items.map((x) => <BillRow key={x.id} d={x} />)}<Pager pages={load.pages} /></> : <Nothing>No purchase bills yet.</Nothing>}</Async>;
}
function Payments({ id }: { id: string }) {
  const load = usePages((page) => api.get<{ items: PaymentItem[]; found?: number }>("/payments", { partyId: id, page, limit: PAGE }), [id]);
  return <Async load={load}>{(d) => d.items.length ? <>{d.items.map((x) => <Row key={x.id} href={`/payment/${x.id}`} title={`${x.kind === "payment" ? "Paid" : "Received"} ${x.number}`.trim()} sub={`${shortDate(x.date, true)} · ${x.mode} · ${x.against || "On account"}`}
    right={<><Txt size={14} weight="700">{rupees(x.amount)}</Txt>{x.status === "confirmed" ? null : <Badge label={x.status === "cancelled" ? "Cancelled" : x.chequeStatus ?? x.status} />}</>} />)}<Pager pages={load.pages} /></> : <Nothing>No payments yet.</Nothing>}</Async>;
}
function Items({ id }: { id: string }) {
  const load = useLoad(() => api.get<ItemBought[]>(`/parties/${id}/items-bought`), [id]), { rows, pages } = useSlice(load.data ?? [], [id], 10);
  return <Async load={load}>{() => rows.length ? <>{rows.map((x) => <Row key={x.label} title={x.label} sub={`Last on ${shortDate(x.last, true)}`} right={rupees(x.amount)} rightSub={`Qty ${inr(x.qty)}`} />)}<Pager pages={pages} /></> : <Nothing>Nothing bought yet.</Nothing>}</Async>;
}
function Shipments({ id }: { id: string }) {
  const load = usePages((page) => api.get<SalesDocPage>("/sales/docs", { kind: "invoice", transporterId: id, page, limit: PAGE }), [id]);
  return <Async load={load}>{(d) => d.items.length ? <>{d.items.map((x) => <Row key={x.id} href={`/invoice/${x.id}`} title={x.partyName} sub={[x.number, shortDate(x.date, true), x.lrNo ? `LR ${x.lrNo}` : ""].filter(Boolean).join(" · ")} right={rupees(x.total)} />)}<Pager pages={load.pages} /></> : <Nothing>No goods sent with this transporter yet.</Nothing>}</Async>;
}
function Followups({ p }: { p: PartyDetail }) {
  const load = useLoad(() => api.get<FollowupRow[]>("/followups").then((l) => l.filter((x) => (x.partyId ? x.partyId === p.id : x.partyName.trim().toLowerCase() === p.name.trim().toLowerCase())).reverse()), [p.id]);
  return (
    <>
      <Async load={load}>{(l) => l.length ? <>{l.map((x) => <Row key={x.id} title={`${x.kind === "call" ? "Call: " : ""}${x.about}`} sub={shortDate(x.dueAt.slice(0, 10), true)} right={<Badge label={x.done ? "Done" : "Open"} tone={x.done ? "good" : "warn"} />} />)}</> : <Nothing>No follow-ups for this party yet.</Nothing>}</Async>
      <Button kind="ghost" label="Open follow-ups" onPress={() => go("/followups?tab=tasks")} />
    </>
  );
}
function Notes({ p, canEdit, reload }: { p: PartyDetail; canEdit: boolean; reload: () => void }) {
  const [v, setV] = useState(p.notes), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const save = async () => { setBusy(true); setErr(""); try { await api.patch(`/parties/${p.id}`, { notes: v }); reload(); } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); } };
  return (
    <>
      <Field label="Notes" value={v} onChangeText={setV} multiline maxLength={500} editable={canEdit} autoCapitalize="sentences" style={{ minHeight: 110, textAlignVertical: "top", paddingTop: 12 }} />
      {err ? <Note bad>{err}</Note> : null}
      {canEdit ? <Button label="Save notes" busy={busy} disabled={v === p.notes} onPress={() => void save()} /> : null}
    </>
  );
}
function Jobs({ id }: { id: string }) {
  const load = useLoad(() => api.get<JobWorkRow[]>("/job-works").then((l) => l.filter((x) => x.partyId === id && x.status !== "cancelled")), [id]), { rows, pages } = useSlice(load.data ?? [], [id], 10);
  return <Async load={load}>{() => rows.length ? <>{rows.map((j) => <Row key={j.id} href={`/jobwork/${j.id}`} title={`${j.number} · ${j.workType}`} sub={`Sent ${fmtQty(j.sentM)} · Back ${fmtQty(j.receivedM)} · With them ${fmtQty(Math.max(0, j.sentM - j.receivedM))} ${j.materialUnit || "m"}`} right={<Badge label={j.status === "received" ? "All back" : j.status === "part" ? "Part back" : "With them"} tone={j.status === "received" ? "good" : "warn"} />} />)}<Pager pages={pages} /></> : <Nothing>No job work sent to this party.</Nothing>}</Async>;
}
