"use client";
import { ArchiveRows, useArchive } from "../../components/archive-list";
import { useMemo, useState } from "react";
import { Avatar, Btn, Card, Empty, Kpi, ListToolbar, PageHead, exportItems, Tbl, ListSkel } from "../../components/ds";
import { downloadCsv } from "../../lib/csv";
import { commission } from "../../lib/commission-api";
import { rupee } from "../parties/_c/fmt";
import { useSession } from "../session";
import { useSort } from "../../components/use-sort";
import { Err, useLoad } from "../_ext/ui";
import { useRouter } from "next/navigation";
import { DeleteParty } from "../../components/delete-party";

export default function Agents() {
  const s = useSession();
  const { data, error, reload } = useLoad(() => commission.agents(s.team.id), [s.team.id]);
  const [q, setQ] = useState(""), r = useRouter(), [drop, setDrop] = useState<{ id: string; name: string } | null>(null);
  const filtered = useMemo(() => (data?.rows ?? []).filter((r) => !q || `${r.name} ${r.city} ${r.phone}`.toLowerCase().includes(q.toLowerCase())), [data, q]);
  const { rows, sort, onSort } = useSort(filtered, { agent: (a) => a.name, city: (a) => a.city, customers: (a) => a.customers, sales: (a) => a.salesMonth, earned: (a) => a.earned - a.reversed, paid: (a) => a.paid, due: (a) => a.due });
  const arc = useArchive("party:agent", reload);
  return (
    <>
      <PageHead title="Agents" sub="Brokers who bring customers and earn commission"
        primary={{ label: "Add agent", href: "/app/parties/new?kind=agent", hidden: !s.can("parties", "create") }}
        more={exportItems(rows.length ? () => downloadCsv("agents.csv", [["Agent", "City", "Phone", "Commission %", "Basis", "Customers", "Sales this month (before GST)", "Earned", "Paid", "Commission due"], ...rows.map((a) => [a.name, a.city, a.phone, a.commissionRate, a.commissionBasis === "billing" ? "billing" : "payment received", a.customers, a.salesMonth, a.earned - a.reversed, a.paid, a.due])]) : undefined)} />
      <Err>{error}</Err>
      <div className="kpis">
        <Kpi tone="green" label="Agents" value={data?.agents ?? 0} note={`${data?.customers ?? 0} customers`} testId="kpi-agents" />
        <Kpi tone="blue" label="Sales this month (before GST)" value={rupee(data?.salesMonth ?? 0)} note="Through agents" />
        <Kpi tone="purple" label="Commission earned" value={rupee(data?.earned ?? 0)} note="On payments received" testId="kpi-earned" />
        <Kpi tone="orange" label="Commission due" value={rupee(data?.due ?? 0)} note={`${rupee(data?.paid ?? 0)} paid so far`} testId="kpi-due" />
      </div>
      <ListToolbar archive={arc} search={{ value: q, onChange: setQ, placeholder: "Search name, city or phone" }} />
      {arc.on ? <ArchiveRows a={arc} q={q} /> : <>
      {!data ? <ListSkel cols={[26,14,24,12,16,16]} /> : rows.length === 0 ? <Card><Empty icon="users" add={{ label: "Add an agent", href: "/app/parties/new?kind=agent", hidden: !!q || !s.can("parties", "create") }}>{q ? "Nobody matches this search." : "No agents yet. Add one to start tracking commission."}</Empty></Card> : (
        <Tbl cards sort={sort} onSort={onSort} min={900} head={[{ label: "Agent", sortKey: "agent" }, { label: "City", sortKey: "city" }, { label: "Commission" }, { label: "Customers", right: true, sortKey: "customers" }, { label: "Sales this month (before GST)", right: true, sortKey: "sales" }, { label: "Net earned", right: true, sortKey: "earned" }, { label: "Paid", right: true, sortKey: "paid" }, { label: "Commission due", right: true, sortKey: "due" }, { label: "", w: 160 }]}>
          {rows.map((a) => (
            <tr key={a.id} className="rowlink" onClick={() => r.push(`/app/agents/${a.id}`)}>
              <td className="b"><span className="cellp"><Avatar name={a.name} />{a.name}</span></td>
              <td>{a.city || "–"}</td>
              <td>{a.commissionRate}% on {a.commissionBasis === "billing" ? "billing" : "payment received"}{a.rules > 0 ? `, ${a.rules} ${a.rules === 1 ? "rule" : "rules"}` : ""}</td>
              <td className="r">{a.customers}</td><td className="r">{rupee(a.salesMonth)}</td><td className="r">{rupee(a.earned - a.reversed)}</td><td className="r">{rupee(a.paid)}</td><td className="r b">{rupee(a.due)}</td>
              <td className="r"><span style={{ display: "inline-flex", gap: 8 }}>{a.due > 0 && s.can("payments", "create") && <Btn aria-label={`Pay ${a.name}`} onClick={(e) => { e.stopPropagation(); r.push(`/app/agents/${a.id}?pay=1`); }}>Pay</Btn>}<Btn kind="secondary" aria-label={`Open ${a.name}`} onClick={(e) => { e.stopPropagation(); r.push(`/app/agents/${a.id}`); }}>Open</Btn>{s.can("parties", "delete") && <Btn kind="secondary" aria-label={`Delete ${a.name}`} onClick={(e) => { e.stopPropagation(); setDrop({ id: a.id, name: a.name }); }}>Delete</Btn>}</span></td>
            </tr>
          ))}
        </Tbl>
      )}
      </>}
      {drop && <DeleteParty tid={s.team.id} id={drop.id} name={drop.name} onClose={() => setDrop(null)} onDone={() => { setDrop(null); reload(); }} />}
    </>
  );
}
