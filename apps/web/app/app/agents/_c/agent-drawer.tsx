"use client";
import { useEffect, useState } from "react";
import type { CommissionScope } from "@dhagabook/shared";
import { Btn, Card, Chip, Empty, Input, Kpi, Sel, TabsBar, Tbl } from "../../../components/ds";
import { useDebounced } from "../../../components/use-debounced";
import { catalog, parties } from "../../../lib/api";
import { commission } from "../../../lib/commission-api";
import { rupee, longDate } from "../../parties/_c/fmt";
import { useSession } from "../../session";
import { Err, Modal, errMsg, todayIso, useLoad } from "../../_ext/ui";

const SCOPE: Record<CommissionScope, string> = { customer: "Customer", category: "Category", product: "Product" };
const monthStart = () => `${todayIso().slice(0, 7)}-01`;

/** One agent: commission rules, statement for a period, and recording a payout. */
export function AgentDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const s = useSession();
  const { data, error, reload } = useLoad(() => commission.agent(s.team.id, id), [s.team.id, id]);
  const [tab, setTab] = useState("rules"), [pay, setPay] = useState(false);
  const a = data?.agent;
  return (
    <Modal title={a ? `${a.name}, commission` : "Agent"} wide onClose={onClose}>
      <Err>{error}</Err>
      {a && <>
        <div className="kpis">
          <Kpi tone="purple" label="Earned" value={rupee(a.earned)} note="As customers paid" />
          <Kpi tone="red" label="Reversed" value={rupee(a.reversed)} note="Credit notes, cancelled receipts" />
          <Kpi tone="blue" label="Paid out" value={rupee(a.paid)} />
          <Kpi tone="orange" label="Commission due" value={rupee(a.due)} testId="agent-due" />
        </div>
        <div className="flex sb">
          <p className="sub">Default {a.commissionRate}% on {a.commissionBasis === "billing" ? "billing" : "payment received"}. Rules below override it, most specific first: product, category, customer.</p>
          {s.can("payments", "create") && <Btn icon="plus" onClick={() => setPay(true)} disabled={a.due <= 0}>Record payout</Btn>}
        </div>
        <TabsBar items={[{ id: "rules", label: "Commission rules" }, { id: "statement", label: "Statement" }]} value={tab} onChange={setTab} />
        {tab === "rules" ? <Rules id={id} onChanged={reload} /> : <Statement id={id} onChanged={reload} />}
        {pay && <Payout id={id} due={a.due} onClose={() => setPay(false)} onSaved={() => { setPay(false); void reload(); }} />}
      </>}
    </Modal>
  );
}

function Rules({ id, onChanged }: { id: string; onChanged: () => Promise<void> }) {
  const s = useSession();
  const { data, reload } = useLoad(() => commission.agent(s.team.id, id), [s.team.id, id]);
  const [scope, setScope] = useState<CommissionScope>("customer"), [target, setTarget] = useState(""), [rate, setRate] = useState(""), [find, setFind] = useState("");
  const [opts, setOpts] = useState<{ id: string; name: string }[]>([]), [err, setErr] = useState<string>();
  const dq = useDebounced(find);
  useEffect(() => {
    setTarget(""); setOpts([]);
    if (scope === "customer") void parties.search(s.team.id, "", "customer").then((l) => setOpts(l.map((p) => ({ id: p.id, name: p.name })))).catch(() => undefined);
    else if (scope === "category") void catalog.categories(s.team.id).then((l) => setOpts(l.filter((c) => !c.archived).map((c) => ({ id: c.id, name: c.name })))).catch(() => undefined);
  }, [scope, s.team.id]);
  useEffect(() => {
    if (scope !== "product" || !dq.trim()) return;
    void catalog.list(s.team.id, { q: dq, limit: "20" }).then((p) => setOpts(p.items.map((x) => ({ id: x.id, name: `${x.designNo} ${x.name}` })))).catch(() => undefined);
  }, [scope, dq, s.team.id]);
  const can = s.can("parties", "edit");
  const save = async () => {
    setErr(undefined);
    try { await commission.setRule(s.team.id, id, { scope, targetId: target, rate: Number(rate) }); setRate(""); setTarget(""); await reload(); await onChanged(); } catch (e) { setErr(errMsg(e)); }
  };
  const del = async (rid: string) => { try { await commission.deleteRule(s.team.id, rid); await reload(); await onChanged(); } catch (e) { setErr(errMsg(e)); } };
  return (
    <>
      {can && (
        <div className="fgrid c3">
          <Sel label="Applies to" value={scope} onChange={(e) => setScope(e.target.value as CommissionScope)}>{(Object.keys(SCOPE) as CommissionScope[]).map((k) => <option key={k} value={k}>{SCOPE[k]}</option>)}</Sel>
          {scope === "product" && <Input label="Search product" value={find} placeholder="Design number or name" onChange={(e) => setFind(e.target.value)} />}
          <Sel label={SCOPE[scope]} value={target} onChange={(e) => setTarget(e.target.value)}><option value="">Select {SCOPE[scope].toLowerCase()}</option>{opts.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</Sel>
          <Input label="Commission %" type="number" min={0} max={100} step="0.01" value={rate} onChange={(e) => setRate(e.target.value)} />
          <div className="ag-add"><Btn kind="secondary" disabled={!target || rate === ""} onClick={() => void save()}>Add rule</Btn></div>
        </div>
      )}
      <Err>{err}</Err>
      {!data || data.rules.length === 0 ? <Card><Empty>No rules yet. Every sale earns the default rate.</Empty></Card> : (
        <Tbl min={480} head={[{ label: "Applies to" }, { label: "Name" }, { label: "Commission", right: true }, { label: "", w: 90 }]}>
          {data.rules.map((r) => (
            <tr key={r.id}><td><Chip tone="blue">{SCOPE[r.scope]}</Chip></td><td className="b">{r.targetName}</td><td className="r">{r.rate}%</td>
              <td className="r">{can && <Btn kind="secondary" aria-label={`Remove rule for ${r.targetName}`} onClick={() => void del(r.id)}>Remove</Btn>}</td></tr>
          ))}
        </Tbl>
      )}
    </>
  );
}

function Statement({ id, onChanged }: { id: string; onChanged: () => Promise<void> }) {
  const s = useSession();
  const [from, setFrom] = useState(monthStart()), [to, setTo] = useState(todayIso()), [err, setErr] = useState<string>();
  const { data, error, reload } = useLoad(() => commission.statement(s.team.id, id, from, to), [s.team.id, id, from, to]);
  const cancel = async (pid: string) => { try { await commission.cancelPayout(s.team.id, pid); await reload(); await onChanged(); } catch (e) { setErr(errMsg(e)); } };
  return (
    <>
      <div className="fgrid"><Input label="From" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /><Input label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div>
      <Err>{error ?? err}</Err>
      {data && <div className="kpis" data-testid="stmt-totals">
        <Kpi tone="green" label="Opening due" value={rupee(data.opening)} /><Kpi tone="purple" label="Earned" value={rupee(data.earned)} /><Kpi tone="red" label="Reversed" value={rupee(data.reversed)} />
        <Kpi tone="blue" label="Paid" value={rupee(data.paid)} /><Kpi tone="orange" label="Closing due" value={rupee(data.due)} />
      </div>}
      {!data || data.rows.length === 0 ? <Card><Empty>Nothing earned or paid in this period.</Empty></Card> : (
        <Tbl min={640} head={[{ label: "Date" }, { label: "Type" }, { label: "Reference" }, { label: "Customer" }, { label: "Cash applied", right: true }, { label: "Rate", right: true }, { label: "Commission", right: true }, { label: "", w: 90 }]}>
          {data.rows.map((r) => (
            <tr key={`${r.kind}${r.id}`}><td>{longDate(r.date)}</td><td><Chip tone={r.kind === "earned" ? "green" : r.kind === "reversed" ? "red" : "blue"}>{r.kind === "earned" ? "Earned" : r.kind === "reversed" ? "Reversed" : "Paid"}</Chip></td>
              <td>{r.ref}</td><td>{r.party || "–"}</td><td className="r">{r.kind === "paid" ? "" : rupee(Math.abs(r.base))}</td><td className="r">{r.kind === "paid" ? "" : `${Number(r.rate.toFixed(2))}%`}</td><td className="r b">{rupee(r.amount)}</td>
              <td className="r">{r.kind === "paid" && s.can("payments", "edit") && <Btn kind="secondary" aria-label={`Cancel payout ${r.ref}`} onClick={() => void cancel(r.id)}>Cancel</Btn>}</td></tr>
          ))}
        </Tbl>
      )}
    </>
  );
}

function Payout({ id, due, onClose, onSaved }: { id: string; due: number; onClose: () => void; onSaved: () => void }) {
  const s = useSession();
  const [f, setF] = useState({ amount: String(due), date: todayIso(), mode: "cash", reference: "", note: "" });
  const [err, setErr] = useState<string>(), [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true); setErr(undefined);
    try { await commission.payout(s.team.id, id, { amount: Number(f.amount), date: f.date, mode: f.mode, reference: f.reference, note: f.note }); onSaved(); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <Modal title="Record payout" onClose={onClose} footer={<><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn busy={busy} onClick={() => void save()}>Save payout</Btn></>}>
      <div className="fgrid">
        <Input label="Amount" type="number" min={0} step="0.01" hint={`Commission due ${rupee(due)}`} value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
        <Input label="Date" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
        <Sel label="Mode" value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })}><option value="cash">Cash</option><option value="bank">Bank transfer</option><option value="upi">UPI</option><option value="cheque">Cheque</option></Sel>
        <Input label="Reference" value={f.reference} maxLength={60} placeholder="UTR or cheque no." onChange={(e) => setF({ ...f, reference: e.target.value })} />
        <Input label="Note" value={f.note} maxLength={200} onChange={(e) => setF({ ...f, note: e.target.value })} />
      </div>
      <Err>{err}</Err>
    </Modal>
  );
}
