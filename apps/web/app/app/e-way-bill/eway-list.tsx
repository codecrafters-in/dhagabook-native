"use client";
import { ArchiveRows, useArchive } from "../../components/archive-list";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { EWAY_NOTE, EWAY_STAGES, type SalesDocItem } from "@dhagabook/shared";
import { Btn, Card, Chip, Empty, Kpi, PageHead, ListToolbar, SkelRows, TabsBar, Tbl, SearchBox } from "../../components/ds";
import { gst } from "../../lib/ext-api";
import { sales } from "../../lib/api";
import { useSession } from "../session";
import { useEwayLimit } from "../../components/eway-limit";
import { CheckAll, CheckRow, Err, ExportPrint, Modal as Dialog, RowMenu, downloadJson, errMsg, exportRows, useLoad, useSelection } from "../_ext/ui";
import { todayIso } from "../../lib/dates";

type Tab = "all" | "Pending" | "Generated" | "Cancelled";
const TONE = { Pending: "yellow", Generated: "green", Cancelled: "red" } as const;
const stamp = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "");

/** Pick the invoice a new e-way bill is made from. Invoices that already have a bill are left out; the ones over the limit come first. */
function InvoicePicker({ taken, limit, onClose }: { taken: Set<string>; limit: number; onClose: () => void }) {
  const s = useSession(), router = useRouter();
  const [docs, setDocs] = useState<SalesDocItem[] | null>(null), [q, setQ] = useState(""), [err, setErr] = useState<string>();
  useEffect(() => { void sales.list(s.team.id, { kind: "invoice", book: "gst" }).then((p) => setDocs(p.items), (e) => setErr(errMsg(e))); }, [s.team.id]);
  const shown = (docs ?? []).filter((d) => d.status !== "cancelled" && !taken.has(d.id) && (!q || `${d.number} ${d.partyName}`.toLowerCase().includes(q.toLowerCase())))
    .sort((a, b) => Number(b.total > limit) - Number(a.total > limit) || b.total - a.total);
  return (
    <Dialog title="New e-way bill" onClose={onClose} wide footer={<Btn kind="secondary" onClick={onClose}>Close</Btn>}>
      <p className="sub" style={{ margin: "0 0 10px" }}>Choose the GST invoice to make the bill from. Invoices over ₹{limit.toLocaleString("en-IN")} need one first.</p>
      <SearchBox value={q} onChange={setQ} placeholder="Search invoice or party" />
      <Err>{err}</Err>
      <Tbl cards min={560} head={[{ label: "Invoice" }, { label: "Date" }, { label: "Customer" }, { label: "Value", right: true }, { label: "" , w: 110 }]}>
        {!docs ? <SkelRows cols={5} /> : shown.length === 0 ? <tr><td colSpan={5}><Empty>Every invoice already has an e-way bill, or none is saved yet.</Empty></td></tr> : shown.slice(0, 60).map((d) => (
          <tr key={d.id}><td className="b">{d.number}</td><td>{d.date}</td><td>{d.partyName}</td>
            <td className="r">{`₹${d.total.toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(d.total) ? 0 : 2, maximumFractionDigits: 2 })}`}{d.total > limit && <small className="sub" style={{ display: "block" }}>Needed</small>}</td>
            <td className="r"><Btn kind="secondary" onClick={() => router.push(`/app/e-way-bill/new?doc=${d.id}`)}>Choose</Btn></td></tr>
        ))}
      </Tbl>
    </Dialog>
  );
}

/** The index of e-way bills. A bill is made from its invoice (one per invoice) and finished on its own page. */
export function EWayList() {
  const s = useSession(), router = useRouter(), ewayLimit = useEwayLimit();
  const { data, error, reload } = useLoad(() => gst.eways(s.team.id), [s.team.id]);
  const [tab, setTab] = useState<Tab>("all"), [q, setQ] = useState(""), { sel, toggle, all } = useSelection(), [fail, setFail] = useState<string>(), [picking, setPicking] = useState(false);
  const rows = data?.rows ?? [], today = todayIso();
  const shown = useMemo(() => rows.filter((r) => (tab === "all" || EWAY_STAGES[r.status] === tab) && (!q || `${r.billNo} ${r.vehicleNo} ${r.invoice} ${r.party}`.toLowerCase().includes(q.toLowerCase()))), [rows, tab, q]);
  const picked = rows.filter((r) => sel.has(r.id) && r.status !== "cancelled");
  const bulk = async () => { try { setFail(undefined); downloadJson(picked.length === 1 ? `EWB-${picked[0]!.invoice}.json` : `EWB-bulk-${picked.length}.json`, await gst.ewayPartA(s.team.id, picked.map((r) => r.id))); } catch (e) { setFail(errMsg(e)); } };
  const arc = useArchive("eway", reload);
  return (
    <>
      <PageHead title="e-Way bill" sub="Make an e-way bill from a GST invoice, move goods worth more than the limit in Settings (normally ₹50,000) with a valid bill" primary={{ label: "New e-way bill", onClick: () => setPicking(true) }} more={[{ label: `Download content JSON (${picked.length})`, icon: "download", onClick: () => void bulk(), keep: true, hidden: picked.length === 0 }]} />
      <p className="xt-note" role="note">{EWAY_NOTE} To make one, press New e-way bill and choose the invoice.</p>
      <Err>{error ?? fail}</Err>
      <div className="kpis">
        <Kpi tone="yellow" label="Pending" value={rows.filter((r) => r.status === "draft").length} note="to make on the portal" />
        <Kpi tone="green" label="Generated" value={rows.filter((r) => r.status === "active" || r.status === "done").length} note="on the road" />
        <Kpi tone="orange" label="Ending today" value={data?.endingToday ?? 0} note="open the bill to extend" />
      </div>
      <TabsBar items={[{ id: "all", label: "All" }, { id: "Pending", label: "Pending" }, { id: "Generated", label: "Generated" }, { id: "Cancelled", label: "Cancelled" }]} value={tab} onChange={(v) => setTab(v as Tab)} />
      <ListToolbar archive={arc} search={{ value: q, onChange: setQ, placeholder: "Search bill, invoice or vehicle" }} actions={<ExportPrint onExport={() => exportRows("e-way-bills.csv", ["E-way bill", "Invoice", "Customer", "Status", "Valid upto", "Vehicle"], shown.map((r) => [r.billNo, r.invoice, r.party, EWAY_STAGES[r.status], stamp(r.validTill), r.vehicleNo]))} />} />
      {picking && <InvoicePicker taken={new Set(rows.map((r) => r.docId))} limit={ewayLimit} onClose={() => setPicking(false)} />}
      {arc.on ? <ArchiveRows a={arc} q={q} /> : <>
      {shown.length === 0 ? <Card><Empty>No e-way bills here yet. <Btn kind="secondary" onClick={() => setPicking(true)}>New e-way bill</Btn> or <Link href="/app/invoices">open your invoices</Link>.</Empty></Card> : (
        <Tbl cards min={900} head={[{ label: <CheckAll ids={shown.map((r) => r.id)} sel={sel} all={all} />, w: 44 }, { label: "E-way bill" }, { label: "Invoice" }, { label: "Customer" }, { label: "Invoice value", right: true }, { label: "Status" }, { label: "Valid upto" }, { label: "Vehicle" }, { label: <span className="sr">Actions</span>, w: 56 }]}>
          {shown.map((r) => {
            const st = EWAY_STAGES[r.status];
            return (
              <tr key={r.id} className={sel.has(r.id) ? "sel" : undefined}>
                <td><CheckRow id={r.id} sel={sel} toggle={toggle} /></td>
                <td className="b"><Link href={`/app/e-way-bill/${r.id}`}>{r.billNo || "Not made yet"}</Link></td><td><Link href={`/app/invoices/${r.docId}`}>{r.invoice}</Link></td><td><Link href={`/app/parties/${r.partyId}`}>{r.party}</Link></td><td className="r">{`₹${r.total.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`}{r.total <= ewayLimit && r.status === "draft" && <small className="sub" style={{ display: "block" }}>Within ₹{ewayLimit.toLocaleString("en-IN")}: not required</small>}</td>
                <td><Chip tone={TONE[st]}>{r.status === "active" && r.validTill?.startsWith(today) ? "Ends today" : st}</Chip></td>
                <td>{stamp(r.validTill) || "–"}</td><td>{r.vehicleNo || "–"}</td>
                <td className="r"><RowMenu items={[
                  { label: "Open", onClick: () => router.push(`/app/e-way-bill/${r.id}`) },
                  { label: "Print challan", onClick: () => router.push(`/app/e-way-bill/${r.id}/print`) },
                ]} /></td>
              </tr>
            );
          })}
        </Tbl>
      )}
      </>}
    </>
  );
}
