"use client";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import type { AgeingRow, PartyRow } from "@dhagabook/shared";
import { ApiError, parties } from "../../../lib/api";
import { downloadCsv } from "../../../lib/csv";
import { Btn, Card, Empty, Fld, Ico, PageHead, Sel, Tbl, usePop } from "../../../components/ds";
import { longDate, rupee } from "../../parties/_c/fmt";
import { useSession } from "../../session";

const dash = (n: number) => (n ? rupee(n) : "-");
const b030 = (r: AgeingRow) => r.notDue + r.d1_30;
const iso = (d: Date) => d.toISOString().slice(0, 10);

function Inner() {
  const s = useSession(), pop = usePop();
  const type = useSearchParams().get("type") === "payable" ? "payable" : "receivable";
  const [asOf, setAsOf] = useState(iso(new Date())), [partyId, setPartyId] = useState(""), [agentId, setAgentId] = useState(""), [book, setBook] = useState("gst"), [cmp, setCmp] = useState(false);
  const [rows, setRows] = useState<AgeingRow[] | null>(null), [prev, setPrev] = useState<AgeingRow[]>([]), [error, setError] = useState<string>();
  const [people, setPeople] = useState<PartyRow[]>([]), [agents, setAgents] = useState<PartyRow[]>([]);
  const kind = type === "payable" ? "vendor" : "customer", one = type === "payable" ? "vendors" : "customers";
  useEffect(() => { parties.list(s.team.id, { kind }).then((p) => setPeople(p.items), () => undefined); parties.list(s.team.id, { kind: "agent" }).then((p) => setAgents(p.items), () => undefined); }, [s.team.id, kind]);
  useEffect(() => {
    setRows(null); const f = { partyId, agentId };
    parties.ageing(s.team.id, type, book, asOf, f).then((r) => { setRows(r); setError(undefined); }, (e) => setError(e instanceof ApiError ? e.message : "Could not load."));
    if (cmp) { const d = new Date(asOf + "T00:00:00Z"); d.setUTCMonth(d.getUTCMonth() - 1); parties.ageing(s.team.id, type, book, iso(d), f).then(setPrev, () => setPrev([])); }
  }, [s.team.id, type, book, asOf, partyId, agentId, cmp]);
  const sum = (k: (r: AgeingRow) => number, a = rows ?? []) => a.reduce((t, r) => t + k(r), 0);
  const title = type === "payable" ? "Payable ageing" : "Receivable ageing";
  const prevTotal = (id: string) => prev.find((p) => p.partyId === id)?.total ?? 0;
  const table = (): (string | number)[][] => [["Party", "0 to 30 days", "31 to 60", "61 to 90", "Over 90", "Total"], ...(rows ?? []).map((r) => [r.name, b030(r), r.d31_60, r.d61_90, r.d90, r.total]), ["All parties", sum(b030), sum((r) => r.d31_60), sum((r) => r.d61_90), sum((r) => r.d90), sum((r) => r.total)]];
  const text = `${title} as on ${longDate(asOf)}: total ${rupee(sum((r) => r.total))}`;
  const xls = () => {
    const t = table(), html = `<table>${t.map((r) => `<tr>${r.map((c) => `<td>${String(c).replace(/[<&]/g, "")}</td>`).join("")}</tr>`).join("")}</table>`;
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([html], { type: "application/vnd.ms-excel" })); a.download = `${type}-ageing-${asOf}.xls`; a.click();
  };
  return (
    <>
      <PageHead title={title} sub={`What ${one} ${type === "payable" ? "you owe" : "owe"}, by how long it has been pending, as on ${longDate(asOf)}`} crumbs={[{ href: "/app/reports", label: "Reports" }, { label: title }]}>
        <a className="btn secondary" target="_blank" rel="noreferrer" href={`https://wa.me/?text=${encodeURIComponent(text)}`}><Ico n="chat" size={18} />Share on WhatsApp</a>
        <div className="rel" ref={pop.ref}>
          <Btn kind="secondary" icon="download" aria-expanded={pop.open} aria-haspopup="menu" onClick={() => pop.setOpen(!pop.open)}>Export<Ico n="chevron" size={16} /></Btn>
          {pop.open && <div className="pr-menu" role="menu">
            <button type="button" role="menuitem" onClick={xls}><Ico n="download" size={18} />Excel (.xlsx)</button>
            <button type="button" role="menuitem" onClick={() => window.print()}><Ico n="print" size={18} />PDF</button>
            <button type="button" role="menuitem" onClick={() => downloadCsv(`${type}-ageing-${asOf}.csv`, table())}><Ico n="download" size={18} />CSV</button>
            <a role="menuitem" target="_blank" rel="noreferrer" href={`https://wa.me/?text=${encodeURIComponent(text)}`}><Ico n="chat" size={18} />Send on WhatsApp</a>
            <a role="menuitem" href={`mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(text)}`}><Ico n="share" size={18} />Send by email</a>
          </div>}
        </div>
        <Btn kind="secondary" icon="print" onClick={() => window.print()}>Print</Btn>
      </PageHead>
      <div className="pr-filters">
        <Fld className="" label=""><input type="date" aria-label="As on" value={asOf} onChange={(e) => e.target.value && setAsOf(e.target.value)} /></Fld>
        <Sel aria-label={`All ${one}`} value={partyId} onChange={(e) => setPartyId(e.target.value)}><option value="">All {one}</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Sel>
        <Sel aria-label="All agents" value={agentId} onChange={(e) => setAgentId(e.target.value)}><option value="">All agents</option>{agents.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Sel>
        {s.team.ch && <Sel aria-label="Book" value={book} onChange={(e) => setBook(e.target.value)}><option value="gst">GST</option><option value="ch">CH</option></Sel>}
        <Btn kind="secondary" aria-pressed={cmp} className={cmp ? "soft" : undefined} onClick={() => setCmp(!cmp)}>Compare with last month</Btn>
      </div>
      {error && <p className="err" role="alert">{error}</p>}
      {!rows ? <Card><div className="skel" style={{ height: 140 }} aria-busy="true" /></Card> : rows.length === 0 ? <Card><Empty>Nothing outstanding.</Empty></Card> : (
        <Tbl min={640} head={[{ label: "Party" }, { label: "0 to 30 days", right: true }, { label: "31 to 60", right: true }, { label: "61 to 90", right: true }, { label: "Over 90", right: true }, { label: "Total", right: true }, ...(cmp ? [{ label: "Last month", right: true }] : [])]}
          foot={<tfoot><tr><td>All parties</td><td className="r">{dash(sum(b030))}</td><td className="r">{dash(sum((r) => r.d31_60))}</td><td className="r">{dash(sum((r) => r.d61_90))}</td><td className="r">{dash(sum((r) => r.d90))}</td><td className="r" data-testid="ageing-total">{rupee(sum((r) => r.total))}</td>{cmp && <td className="r">{rupee(sum((r) => r.total, prev))}</td>}</tr></tfoot>}>
          {rows.map((r) => <tr key={r.partyId}><td className="b">{r.name}</td><td className="r">{dash(b030(r))}</td><td className="r">{dash(r.d31_60)}</td><td className="r">{dash(r.d61_90)}</td><td className="r">{dash(r.d90)}</td><td className="r b">{rupee(r.total)}</td>{cmp && <td className="r">{rupee(prevTotal(r.partyId))}</td>}</tr>)}
        </Tbl>
      )}
    </>
  );
}
export default function Ageing() { return <Suspense><Inner /></Suspense>; }
