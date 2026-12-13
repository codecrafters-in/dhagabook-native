"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { EWAY_NOTE, EWAY_STAGES } from "@dhagabook/shared";
import { Btn, Card, Chip, Empty, Kpi, LinkBtn, PageHead, SearchBox, TabsBar, Tbl } from "../../components/ds";
import { gst } from "../../lib/ext-api";
import { useSession } from "../session";
import { useEwayLimit } from "../../components/eway-limit";
import { CheckAll, CheckRow, Err, ExportPrint, RowMenu, downloadJson, errMsg, exportRows, useLoad, useSelection } from "../_ext/ui";
import { todayIso } from "../../lib/dates";

type Tab = "all" | "Pending" | "Generated" | "Cancelled";
const TONE = { Pending: "yellow", Generated: "green", Cancelled: "red" } as const;
const stamp = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "");

/** The index of e-way bills. A bill is made from its invoice (one per invoice) and finished on its own page. */
export function EWayList() {
  const s = useSession(), router = useRouter(), ewayLimit = useEwayLimit();
  const { data, error } = useLoad(() => gst.eways(s.team.id), [s.team.id]);
  const [tab, setTab] = useState<Tab>("all"), [q, setQ] = useState(""), { sel, toggle, all } = useSelection(), [fail, setFail] = useState<string>();
  const rows = data?.rows ?? [], today = todayIso();
  const shown = useMemo(() => rows.filter((r) => (tab === "all" || EWAY_STAGES[r.status] === tab) && (!q || `${r.billNo} ${r.vehicleNo} ${r.invoice} ${r.party}`.toLowerCase().includes(q.toLowerCase()))), [rows, tab, q]);
  const picked = rows.filter((r) => sel.has(r.id) && r.status !== "cancelled");
  const bulk = async () => { try { setFail(undefined); downloadJson(picked.length === 1 ? `EWB-${picked[0]!.invoice}.json` : `EWB-bulk-${picked.length}.json`, await gst.ewayPartA(s.team.id, picked.map((r) => r.id))); } catch (e) { setFail(errMsg(e)); } };
  return (
    <>
      <PageHead title="e-Way bill" sub="Make an e-way bill from a GST invoice, move goods worth more than the limit in Settings (normally ₹50,000) with a valid bill">{picked.length > 0 ? <Btn kind="secondary" icon="download" onClick={() => void bulk()}>Download content JSON ({picked.length})</Btn> : <></>}<LinkBtn icon="plus" href="/app/invoices?need=eway">New e-way bill</LinkBtn></PageHead>
      <p className="xt-note" role="note">{EWAY_NOTE} To make one, open the invoice and choose Create e-way bill, or press New e-way bill.</p>
      <Err>{error ?? fail}</Err>
      <div className="kpis">
        <Kpi tone="yellow" label="Pending" value={rows.filter((r) => r.status === "draft").length} note="to make on the portal" />
        <Kpi tone="green" label="Generated" value={rows.filter((r) => r.status === "active" || r.status === "done").length} note="on the road" />
        <Kpi tone="orange" label="Ending today" value={data?.endingToday ?? 0} note="open the bill to extend" />
      </div>
      <TabsBar items={[{ id: "all", label: "All" }, { id: "Pending", label: "Pending" }, { id: "Generated", label: "Generated" }, { id: "Cancelled", label: "Cancelled" }]} value={tab} onChange={(v) => setTab(v as Tab)} />
      <div className="xt-bar">
        <div className="l"><SearchBox value={q} onChange={setQ} placeholder="Search bill, invoice or vehicle" /></div>
        <ExportPrint onExport={() => exportRows("e-way-bills.csv", ["E-way bill", "Invoice", "Customer", "Status", "Valid upto", "Vehicle"], shown.map((r) => [r.billNo, r.invoice, r.party, EWAY_STAGES[r.status], stamp(r.validTill), r.vehicleNo]))} />
      </div>
      {shown.length === 0 ? <Card><Empty>No e-way bills here. <Link href="/app/invoices">Open your invoices</Link> and choose Create e-way bill on a confirmed GST invoice.</Empty></Card> : (
        <Tbl cards min={900} head={[{ label: <CheckAll ids={shown.map((r) => r.id)} sel={sel} all={all} />, w: 44 }, { label: "E-way bill" }, { label: "Invoice" }, { label: "Customer" }, { label: "Invoice value", right: true }, { label: "Status" }, { label: "Valid upto" }, { label: "Vehicle" }, { label: <span className="sr">Actions</span>, w: 56 }]}>
          {shown.map((r) => {
            const st = EWAY_STAGES[r.status];
            return (
              <tr key={r.id} className={sel.has(r.id) ? "sel" : undefined}>
                <td><CheckRow id={r.id} sel={sel} toggle={toggle} /></td>
                <td className="b"><Link href={`/app/e-way-bill/${r.id}`}>{r.billNo || "Not made yet"}</Link></td><td><Link href={`/app/invoices/${r.docId}`}>{r.invoice}</Link></td><td><Link href={`/app/parties/${r.partyId}`}>{r.party}</Link></td><td className="r">{`₹${r.total.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`}{r.total <= ewayLimit && r.status === "draft" && <small className="sub" style={{ display: "block" }}>Within ₹{ewayLimit.toLocaleString("en-IN")}: not required</small>}</td>
                <td><Chip tone={TONE[st]}>{r.status === "active" && r.validTill?.startsWith(today) ? "Ends today" : st}</Chip></td>
                <td>{stamp(r.validTill) || "-"}</td><td>{r.vehicleNo || "-"}</td>
                <td className="r"><RowMenu items={[
                  { label: "Open", onClick: () => router.push(`/app/e-way-bill/${r.id}`) },
                  { label: "Print challan", onClick: () => router.push(`/app/e-way-bill/${r.id}/print`) },
                ]} /></td>
              </tr>
            );
          })}
        </Tbl>
      )}
    </>
  );
}
