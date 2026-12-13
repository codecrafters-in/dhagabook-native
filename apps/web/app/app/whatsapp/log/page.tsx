"use client";
import { useCallback, useEffect, useState } from "react";
import type { WhatsappLog } from "@dhagabook/shared";
import { whatsapp } from "../../../lib/api";
import { Btn, Chip, Empty, Kpi, PageHead, SearchBox, SkelRows, Tbl } from "../../../components/ds";
import { Drop, PERIODS, dmy, range, type Period } from "../../../components/acct-ui";
import { useDebounced } from "../../../components/use-debounced";
import { useSession } from "../../session";

const PAGE = 50;
const when = (iso: string) => { const d = new Date(iso); return `${dmy(iso.slice(0, 10))}, ${d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}`; };

export default function MessageLog() {
  const tid = useSession().team.id;
  const [q, setQ] = useState(""), [status, setStatus] = useState("all"), [tpl, setTpl] = useState(""), [period, setPeriod] = useState<Period>("month"), [page, setPage] = useState(0);
  const dq = useDebounced(q, 300);
  const [data, setData] = useState<WhatsappLog | null>(null), [err, setErr] = useState("");
  useEffect(() => { const u = new URLSearchParams(window.location.search); if (u.get("status")) setStatus(u.get("status")!); if (u.get("q")) setQ(u.get("q")!); }, []);
  useEffect(() => { setPage(0); }, [dq, status, tpl, period]);
  const load = useCallback(() => {
    const r = range(period);
    whatsapp.log(tid, { status, q: dq, template: tpl, from: period === "all" ? "" : r.from, to: period === "all" ? "" : r.to, limit: String(PAGE), offset: String(page * PAGE) }).then((d) => { setData(d); setErr(""); }, (e) => setErr(e instanceof Error ? e.message : "Could not load"));
  }, [tid, status, dq, tpl, period, page]);
  useEffect(load, [load]);
  const rows = data?.rows ?? [], pages = Math.max(1, Math.ceil((data?.total ?? 0) / PAGE));
  return (
    <>
      <PageHead title="Message log" sub="Every WhatsApp message we sent, to whom, and why it failed" crumbs={[{ href: "/app/whatsapp", label: "WhatsApp" }, { label: "Message log" }]}>
      </PageHead>
      <div className="kpis">
        <Kpi tone="blue" label="Messages (this filter)" value={data ? String(data.total) : "…"} />
        <Kpi tone="red" label="Failed in last 7 days" value={data ? String(data.failed) : "…"} note="Open Failed to see the reasons" />
      </div>
      <div className="stk-bar">
        <div>
          <SearchBox value={q} onChange={setQ} placeholder="Search customer, number or reason" />
          <Drop label="Period" value={period} options={PERIODS} onChange={setPeriod} />
          <Drop label="All statuses" value={status} options={[{ id: "all", label: "All statuses" }, { id: "sent", label: "Sent" }, { id: "failed", label: "Failed" }]} onChange={setStatus} active={status !== "all"} />
          <Drop label="All templates" value={tpl} options={[{ id: "", label: "All templates" }, ...(data?.templates ?? []).map((t) => ({ id: t, label: t }))]} onChange={setTpl} active={!!tpl} />
        </div>
      </div>
      {err && <p className="err" role="alert">{err}</p>}
      <Tbl cards min={820} head={[{ label: "When" }, { label: "Customer" }, { label: "Template" }, { label: "Status" }, { label: "Reason" }]}>
        {!data ? <SkelRows cols={5} /> : rows.length === 0 ? <tr><td colSpan={5}><Empty>No messages match.</Empty></td></tr> : rows.map((m) => (
          <tr key={m.id}>
            <td>{when(m.at)}</td>
            <td className="b">{m.partyName ?? "Unknown number"}<small className="muted" style={{ display: "block", fontWeight: 400 }}>+{m.peer}</small></td>
            <td>{m.templateName || m.kind}</td>
            <td><Chip tone={m.status === "failed" ? "red" : "green"}>{m.status === "failed" ? "Failed" : "Sent"}</Chip></td>
            <td>{m.error ? <>{m.error}{m.errorCode && <small className="muted" style={{ display: "block" }}>Meta code {m.errorCode}</small>}</> : "—"}</td>
          </tr>))}
      </Tbl>
      {data && data.total > PAGE && (
        <div className="wa-actions" style={{ justifyContent: "center" }}>
          <Btn kind="secondary" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</Btn>
          <span className="hint" aria-live="polite">Page {page + 1} of {pages}</span>
          <Btn kind="secondary" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Next</Btn>
        </div>)}
    </>
  );
}
