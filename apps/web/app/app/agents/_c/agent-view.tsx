"use client";
import { useEffect, useState } from "react";
import type { AccountBalance } from "@dhagabook/shared";
import Link from "next/link";
import { parties, payments, sales } from "../../../lib/api";
import { Btn, Card, Chip, Empty, Input, Kpi, LinkBtn, PageHead, Sel, TabsBar, Tbl, ListSkel } from "../../../components/ds";
import { RuleTable } from "./rule-builder";
import { commission } from "../../../lib/commission-api";
import { rupee, longDate } from "../../parties/_c/fmt";
import { useSession } from "../../session";
import { Err, Modal, errMsg, todayIso, useLoad } from "../../_ext/ui";

const monthStart = () => `${todayIso().slice(0, 7)}-01`;

/** One agent as a page: details and rules like any other record, Edit opens the same form used to create it. */
export function AgentView({ id }: { id: string }) {
  const s = useSession();
  const { data, error, reload } = useLoad(() => commission.agent(s.team.id, id), [s.team.id, id]);
  const [tab, setTab] = useState("rules"), [pay, setPay] = useState(false);
  const a = data?.agent;
  const wantPay = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("pay") === "1";
  useEffect(() => { if (wantPay && a && a.due > 0) setPay(true); }, [wantPay, a]);
  return (
    <>
      <PageHead title={a?.name ?? "Agent"} sub={a ? [a.city, a.phone].filter(Boolean).join(" · ") || "Commission agent" : ""} crumbs={[{ href: "/app/agents", label: "Agents" }, { label: a?.name ?? "Agent" }]}>
        {s.can("parties", "edit") && <LinkBtn kind="secondary" icon="edit" href={`/app/parties/${id}/edit`}>Edit</LinkBtn>}
        {s.can("payments", "create") && a && <Btn icon="plus" onClick={() => setPay(true)} disabled={a.due <= 0}>Record payout</Btn>}
      </PageHead>
      <Err>{error}</Err>
      {a && <>
        <div className="ag-stats">
          <div className="ag-stat"><span>Earned</span><b>{rupee(a.earned)}</b><small>As customers paid</small></div>
          <div className="ag-stat"><span>Reversed</span><b>{rupee(a.reversed)}</b><small>Credit notes, cancelled receipts</small></div>
          <div className="ag-stat"><span>Paid out</span><b>{rupee(a.paid)}</b></div>
          <div className="ag-stat due" data-testid="agent-due"><span>Commission due</span><b>{rupee(a.due)}</b></div>
        </div>
        <Card>
          <p className="sub ag-note">Default <b>{a.commissionRate}%</b> on {a.commissionBasis === "billing" ? "billing" : "payment received"}. A rule overrides it. The most specific rule wins: product, then category, then customer. Use Edit to change the rules.</p>
          <TabsBar items={[{ id: "rules", label: "Commission rules" }, { id: "statement", label: "Statement" }, { id: "customers", label: "Customers" }, { id: "bills", label: "Bills" }]} value={tab} onChange={setTab} />
          {tab === "rules" ? <RuleTable rules={(data?.rules ?? []).map((r) => ({ id: r.id, scope: r.scope, targetId: r.targetId, targetName: r.targetName, rate: r.rate }))} /> : tab === "statement" ? <Statement id={id} onChanged={reload} /> : <AgentLists id={id} bills={tab === "bills"} />}
        </Card>
        {pay && <Payout id={id} due={a.due} onClose={() => setPay(false)} onSaved={() => { setPay(false); void reload(); }} />}
      </>}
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
      {!data && !error ? <ListSkel cols={[12,12,16,24,14,10,12]} /> : !data || data.rows.length === 0 ? <Card><Empty>Nothing earned or paid in this period.</Empty></Card> : (
        <Tbl min={640} head={[{ label: "Date" }, { label: "Type" }, { label: "Reference" }, { label: "Customer" }, { label: "Cash applied", right: true }, { label: "Rate", right: true }, { label: "Commission", right: true }, { label: "", w: 90 }]}>
          {data.rows.map((r) => (
            <tr key={`${r.kind}${r.id}`}><td>{longDate(r.date)}</td><td><Chip tone={r.kind === "earned" ? "green" : r.kind === "reversed" ? "red" : "blue"}>{r.kind === "earned" ? "Earned" : r.kind === "reversed" ? "Reversed" : "Paid"}</Chip></td>
              <td>{r.invoiceId ? <Link href={`/app/invoices/${r.invoiceId}`} title="Open the invoice">{r.ref}</Link> : r.ref}</td><td>{r.party || "–"}</td><td className="r">{r.kind === "paid" ? "" : rupee(Math.abs(r.base))}</td><td className="r">{r.kind === "paid" ? "" : `${Number(r.rate.toFixed(2))}%`}</td><td className="r b">{rupee(r.amount)}</td>
              <td className="r">{r.kind === "paid" && s.can("payments", "edit") && <Btn kind="secondary" aria-label={`Cancel payout ${r.ref}`} onClick={() => void cancel(r.id)}>Cancel</Btn>}</td></tr>
          ))}
        </Tbl>
      )}
    </>
  );
}

function Payout({ id, due, onClose, onSaved }: { id: string; due: number; onClose: () => void; onSaved: () => void }) {
  const s = useSession();
  const [f, setF] = useState({ amount: String(due), date: todayIso(), mode: "cash", reference: "", note: "", accountId: "" });
  const [accs, setAccs] = useState<AccountBalance[]>([]);
  useEffect(() => { void payments.balances(s.team.id).then(setAccs, () => undefined); }, [s.team.id]);
  const pool = accs.filter((a) => a.book === "gst" || s.team.ch), want = f.mode === "cash" ? "cash" : "bank";
  useEffect(() => { setF((x) => (pool.some((a) => a.id === x.accountId && a.kind === want) ? x : { ...x, accountId: (pool.find((a) => a.kind === want) ?? pool[0])?.id ?? "" })); }, [f.mode, accs]);
  const [err, setErr] = useState<string>(), [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true); setErr(undefined);
    try { await commission.payout(s.team.id, id, { amount: Number(f.amount), date: f.date, mode: f.mode, reference: f.reference, note: f.note, accountId: f.accountId || undefined }); onSaved(); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <Modal title="Record payout" onClose={onClose} footer={<><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn busy={busy} onClick={() => void save()}>Save payout</Btn></>}>
      <div className="fgrid">
        <Input label="Amount" type="number" min={0} step="0.01" hint={`Commission due ${rupee(due)}`} value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
        <Input label="Date" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
        <Sel label="Mode" value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })}><option value="cash">Cash</option><option value="bank">Bank transfer</option><option value="upi">UPI</option><option value="cheque">Cheque</option></Sel>
        <Sel label="Paid from" value={f.accountId} onChange={(e) => setF({ ...f, accountId: e.target.value })}>{pool.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Sel>
        <Input label="Reference" value={f.reference} maxLength={60} placeholder="UTR or cheque no." onChange={(e) => setF({ ...f, reference: e.target.value })} />
        <Input label="Note" value={f.note} maxLength={200} onChange={(e) => setF({ ...f, note: e.target.value })} />
      </div>
      <Err>{err}</Err>
    </Modal>
  );
}

/** The customers this agent brings and the invoices that carry them. */
function AgentLists({ id, bills }: { id: string; bills: boolean }) {
  const s = useSession();
  const { data, error } = useLoad(async () => bills ? { docs: (await sales.list(s.team.id, { kind: "invoice", agentId: id })).items, people: [] } : { docs: [], people: (await parties.list(s.team.id, { kind: "customer", agentId: id })).items }, [s.team.id, id, bills]);
  if (error) return <Err>{error}</Err>;
  if (!data) return <ListSkel cols={4} rows={4} compact />;
  if (bills) return data.docs.length === 0 ? <Empty>No invoices carry this agent yet.</Empty> : (
    <Tbl cards min={420} head={[{ label: "Invoice" }, { label: "Date" }, { label: "Customer" }, { label: "Amount", right: true }]}>
      {data.docs.map((d) => <tr key={d.id}><td className="b"><Link href={`/app/invoices/${d.id}`}>{d.number}</Link></td><td>{longDate(d.date)}</td><td><Link href={`/app/parties/${d.partyId}`}>{d.partyName}</Link></td><td className="r">{rupee(d.total)}</td></tr>)}
    </Tbl>
  );
  return data.people.length === 0 ? <Empty>No customer has this agent yet.</Empty> : (
    <Tbl cards min={420} head={[{ label: "Customer" }, { label: "Phone" }]}>
      {data.people.map((p) => <tr key={p.id}><td className="b"><Link href={`/app/parties/${p.id}`}>{p.name}</Link></td><td>{p.phone}</td></tr>)}
    </Tbl>
  );
}
