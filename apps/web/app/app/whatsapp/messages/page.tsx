"use client";
import { useCallback, useEffect, useState } from "react";
import type { WhatsappLog } from "@dhagabook/shared";
import { whatsapp } from "../../../lib/api";
import { Btn, Chip, Empty, Kpi, PageHead, SearchBox, SkelRows, Tbl } from "../../../components/ds";
import { Drop, PERIODS, dmy, range, type Period } from "../../../components/acct-ui";
import { PartyPicker } from "../../../components/party-picker";
import { useDebounced } from "../../../components/use-debounced";
import { useSession } from "../../session";

const PAGE = 50;
/** One place for every WhatsApp message we sent: all, sent, failed, or one customer's history. */
const TABS = [["all", "All"], ["sent", "Sent"], ["failed", "Failed"], ["customer", "Customer history"]] as const;
type Tab = (typeof TABS)[number][0];
const when = (iso: string) => { const d = new Date(iso); return `${dmy(iso.slice(0, 10))}, ${d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}`; };

export default function Messages() {
  const tid = useSession().team.id;
  const [tab, setTab] = useState<Tab>("all");
  const [q, setQ] = useState(""), [tpl, setTpl] = useState(""), [period, setPeriod] = useState<Period>("month"), [page, setPage] = useState(0);
  const [customer, setCustomer] = useState<string | null>(null);
  const dq = useDebounced(q, 300);
  const [data, setData] = useState<WhatsappLog | null>(null), [err, setErr] = useState("");
  // Links from other screens open a tab directly: ?tab=failed, or ?tab=customer&q=name.
  useEffect(() => {
    const u = new URLSearchParams(window.location.search);
    const t = u.get("tab"); if (t === "sent" || t === "failed" || t === "customer") setTab(t); else if (t === "all") setTab("all");
    if (u.get("q")) setQ(u.get("q")!);
  }, []);
  useEffect(() => { setPage(0); }, [dq, tpl, period, tab, customer]);
  const status = tab === "sent" ? "sent" : tab === "failed" ? "failed" : "all";
  const load = useCallback(() => {
    const r = range(period);
    whatsapp.log(tid, { status, q: tab === "customer" ? (customer ?? dq) : dq, template: tpl, from: period === "all" ? "" : r.from, to: period === "all" ? "" : r.to, limit: String(PAGE), offset: String(page * PAGE) }).then((d) => { setData(d); setErr(""); }, (e) => setErr(e instanceof Error ? e.message : "Could not load"));
  }, [tid, status, dq, tpl, period, page, tab, customer]);
  useEffect(load, [load]);
  const rows = data?.rows ?? [], pages = Math.max(1, Math.ceil((data?.total ?? 0) / PAGE));
  return (
    <>
      <PageHead title="Messages" sub="Every WhatsApp message we sent, to whom, and why it failed" crumbs={[{ href: "/app/whatsapp", label: "WhatsApp" }, { label: "Messages" }]} />
      <div className="tabsbar" role="tablist" aria-label="Message views">
        {TABS.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "on" : undefined} onClick={() => setTab(id)}>{label}</button>)}
      </div>
      <div className="kpis">
        <Kpi tone="blue" label="Messages (this view)" value={data ? String(data.total) : "…"} />
        <Kpi tone="red" label="Failed in last 7 days" value={data ? String(data.failed) : "…"} note="Open the Failed tab to see the reasons" />
      </div>
      <div className="stk-bar">
        <div>
          {tab === "customer" ? (
            <PartyPicker label="Customer" value={customer ?? undefined} hint="Choose a customer to see every message sent to them" onPick={(p) => { setCustomer(p.name); setQ(p.name); }} />
          ) : (
            <SearchBox value={q} onChange={setQ} placeholder="Search customer, number or reason" />
          )}
          <Drop label="Period" value={period} options={PERIODS} onChange={setPeriod} />
          <Drop label="All templates" value={tpl} options={[{ id: "", label: "All templates" }, ...(data?.templates ?? []).map((t) => ({ id: t, label: t }))]} onChange={setTpl} active={!!tpl} />
        </div>
      </div>
      {tab === "customer" && !customer && !q ? <p className="empty">Choose a customer above.</p> : (
        <>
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
      )}
    </>
  );
}
