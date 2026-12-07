"use client";
import { useMemo, useState } from "react";
import { Avatar, Btn, Card, Empty, Kpi, LinkBtn, PageHead, SearchBox, Tbl } from "../../components/ds";
import { commission } from "../../lib/commission-api";
import { rupee } from "../parties/_c/fmt";
import { useSession } from "../session";
import { Err, useLoad } from "../_ext/ui";
import { AgentDrawer } from "./_c/agent-drawer";

export default function Agents() {
  const s = useSession();
  const { data, error, reload } = useLoad(() => commission.agents(s.team.id), [s.team.id]);
  const [q, setQ] = useState(""), [open, setOpen] = useState<string | null>(null);
  const rows = useMemo(() => (data?.rows ?? []).filter((r) => !q || `${r.name} ${r.city} ${r.phone}`.toLowerCase().includes(q.toLowerCase())), [data, q]);
  return (
    <>
      <PageHead title="Agents" sub="Brokers who bring customers and earn commission">
        {s.can("parties", "create") && <LinkBtn icon="plus" href="/app/parties/new?kind=agent">Add agent</LinkBtn>}
      </PageHead>
      <Err>{error}</Err>
      <div className="kpis">
        <Kpi tone="green" label="Agents" value={data?.agents ?? 0} note={`${data?.customers ?? 0} customers`} testId="kpi-agents" />
        <Kpi tone="blue" label="Sales this month" value={rupee(data?.salesMonth ?? 0)} note="Through agents" />
        <Kpi tone="purple" label="Commission earned" value={rupee(data?.earned ?? 0)} note="On payments received" testId="kpi-earned" />
        <Kpi tone="orange" label="Commission due" value={rupee(data?.due ?? 0)} note={`${rupee(data?.paid ?? 0)} paid so far`} testId="kpi-due" />
      </div>
      <div className="flex sb"><SearchBox value={q} onChange={setQ} placeholder="Search name, city or phone" /></div>
      {!data ? <Card><div className="skel" style={{ height: 160 }} aria-busy="true" /></Card> : rows.length === 0 ? <Card><Empty>No agents found. Add an agent to start tracking commission.</Empty></Card> : (
        <Tbl min={900} head={[{ label: "Agent" }, { label: "City" }, { label: "Commission" }, { label: "Customers", right: true }, { label: "Sales this month", right: true }, { label: "Earned", right: true }, { label: "Paid", right: true }, { label: "Commission due", right: true }, { label: "", w: 120 }]}>
          {rows.map((a) => (
            <tr key={a.id}>
              <td className="b"><span className="cellp"><Avatar name={a.name} />{a.name}</span></td>
              <td>{a.city || "–"}</td>
              <td>{a.commissionRate}% on {a.commissionBasis === "billing" ? "billing" : "payment received"}{a.rules > 0 ? `, ${a.rules} ${a.rules === 1 ? "rule" : "rules"}` : ""}</td>
              <td className="r">{a.customers}</td><td className="r">{rupee(a.salesMonth)}</td><td className="r">{rupee(a.earned - a.reversed)}</td><td className="r">{rupee(a.paid)}</td><td className="r b">{rupee(a.due)}</td>
              <td className="r"><Btn kind="secondary" aria-label={`Open ${a.name}`} onClick={() => setOpen(a.id)}>Open</Btn></td>
            </tr>
          ))}
        </Tbl>
      )}
      {open && <AgentDrawer id={open} onClose={() => { setOpen(null); void reload(); }} />}
    </>
  );
}
