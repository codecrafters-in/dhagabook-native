"use client";
import { useSort } from "../../../components/use-sort";
import { usePager } from "../../../components/pager";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { whatsappLink, type PartyKind, type PartyRow, type PartySummary } from "@dhagabook/shared";
import { ApiError, parties } from "../../../lib/api";
import { downloadCsv } from "../../../lib/csv";
import { useDebounced } from "../../../components/use-debounced";
import { Btn, Card, Chip, Empty, Fab, Ico, Kpi, LinkBtn, PageHead, SearchBox, Sel, Tbl } from "../../../components/ds";
import { RowMenu, StkBar } from "../../../components/acct-ui";
import { DeleteParty } from "../../../components/delete-party";
import { BulkDelete } from "../../../components/delete-flow";
import { useSession } from "../../session";
import { maskGstin, rupee, shortDate } from "./fmt";

const CFG: Record<PartyKind, { title: string; sub: string; one: string; head: string; owed: string }> = {
  customer: { title: "Customers", sub: "Business and retail customers", one: "customer", head: "Customer", owed: "Owes you" },
  vendor: { title: "Vendors", sub: "Mills and suppliers", one: "vendor", head: "Vendor", owed: "You owe" },
  agent: { title: "Agents", sub: "Brokers who bring customers and earn commission", one: "agent", head: "Agent", owed: "" },
  transporter: { title: "Transporters", sub: "Transport companies for e-way bills", one: "transporter", head: "Transporter", owed: "" },
};

export function PartyList({ kind }: { kind: PartyKind }) {
  const c = CFG[kind], s = useSession();
  const [q, setQ] = useState(""), [city, setCity] = useState(""), [agent, setAgent] = useState(""), [bal, setBal] = useState(""), [arch, setArch] = useState("");
  const dq = useDebounced(q, 300);
  const [items, setItems] = useState<PartyRow[] | null>(null), [next, setNext] = useState<string | null>(null);
  const pg = usePager(items ?? [], !!next, () => (next ? run(next) : undefined));
  const [sum, setSum] = useState<PartySummary | null>(null), [agents, setAgents] = useState<PartyRow[]>([]);
  const [error, setError] = useState<string>();
  const [sel, setSel] = useState<string[]>([]), [drop, setDrop] = useState<{ id: string; name: string } | null>(null), [bulk, setBulk] = useState(false);
  const ac = useRef<AbortController | null>(null);
  const run = useCallback(async (cursor?: string) => {
    ac.current?.abort(); const a = (ac.current = new AbortController());
    try {
      const p = await parties.list(s.team.id, { q: dq, kind, city, agentId: agent, hasBalance: bal, archived: arch === "only" ? "only" : undefined, cursor }, a.signal);
      setItems((cur) => (cursor && cur ? [...cur, ...p.items] : p.items)); setNext(p.nextCursor); setError(undefined);
    } catch (e) { if (!a.signal.aborted) setError(e instanceof ApiError ? e.message : "Could not load."); }
  }, [s.team.id, dq, kind, city, agent, bal, arch]);
  useEffect(() => { setItems(null); setSel([]); void run(); return () => ac.current?.abort(); }, [run]);
  useEffect(() => { parties.kindSummary(s.team.id, kind).then(setSum, () => setSum(null)); }, [s.team.id, kind]);
  useEffect(() => { if (kind === "customer") parties.list(s.team.id, { kind: "agent" }).then((p) => setAgents(p.items), () => undefined); }, [s.team.id, kind]);
  const show = kind === "customer" || kind === "vendor";
  const head = kind === "customer" ? ["Customer", "City", "GSTIN", "Agent", "Owes you", "Last bill"]
    : kind === "vendor" ? ["Vendor", "City", "GSTIN", "Terms", "You owe", "Last bill"]
    : kind === "agent" ? ["Agent", "City", "Commission", "Customers", "Sales this month", "Commission due"]
    : ["Transporter", "City", "Transporter ID", "Phone", "Trips this month"];
  const srt = useSort(pg.view, { name: (p) => p.name, city: (p) => p.city ?? "", owed: (p) => (kind === "vendor" ? p.owe : p.owes) });
  const rightFrom = kind === "customer" || kind === "vendor" ? 4 : kind === "agent" ? 3 : 4;
  /** A party that is both customer and vendor shows one net position: what they owe us against what we owe them. */
  const dual = (p: PartyRow, mine: number) => (p.kinds.includes("customer") && p.kinds.includes("vendor") && p.owes > 0 && p.owe > 0 ? `${rupee(mine)} (net ${p.owes >= p.owe ? "they owe you" : "you owe"} ${rupee(Math.abs(p.owes - p.owe))})` : rupee(mine));
  const cells = (p: PartyRow): string[] => kind === "customer" ? [p.city || "–", maskGstin(p.gstin), p.agentName || "Direct", dual(p, p.owes), shortDate(p.lastBill)]
    : kind === "vendor" ? [p.city || "–", maskGstin(p.gstin), p.creditDays ? `Net ${p.creditDays}` : "Immediate", dual(p, p.owe), shortDate(p.lastBill)]
    : kind === "agent" ? [p.city || "–", `${p.commissionRate}% on ${p.commissionBasis === "billing" ? "billing" : "payment received"}`, String(p.customers), rupee(p.salesMonth), rupee(p.commissionDue)]
    : [p.city || "–", maskGstin(p.gstin), p.phone || "–", "–"];
  // A spreadsheet export carries plain numbers, the full GSTIN and empty cells, not display text.
  const csvCells = (p: PartyRow): (string | number)[] => kind === "customer" ? [p.city, p.gstin, p.agentName || "Direct", p.owes, p.lastBill ?? ""]
    : kind === "vendor" ? [p.city, p.gstin, p.creditDays, p.owe, p.lastBill ?? ""]
    : kind === "agent" ? [p.city, p.commissionRate, p.customers, p.salesMonth, p.commissionDue]
    : [p.city, p.gstin, p.phone, ""];
  const exp = () => downloadCsv(`${c.title.toLowerCase()}.csv`, [head, ...(items ?? []).map((p) => [p.name, ...csvCells(p)])]);
  const pick = sel.length ? (items ?? []).filter((p) => sel.includes(p.id)) : [];
  return (
    <>
      <PageHead title={c.title} sub={c.sub}>
        {s.can("parties", "create") && <><LinkBtn kind="secondary" icon="upload" href="/app/parties/import">Import</LinkBtn><LinkBtn icon="plus" href={`/app/parties/new?kind=${kind}`} className="hide-sm">Add {c.one}</LinkBtn></>}
      </PageHead>
      {s.can("parties", "create") && <Fab href={`/app/parties/new?kind=${kind}`} label={`Add ${c.one}`} />}
      {sum && <div className="kpis">
        <Kpi tone="green" label={c.title} value={sum.count} note={kind === "customer" ? `${sum.business} business, ${sum.retail} retail` : kind === "vendor" ? "active this year" : kind === "agent" ? "active" : "saved"} testId="kpi-count" />
        {kind === "customer" && <><Kpi tone="blue" label="Owe you" value={rupee(sum.owed)} note={`${sum.owedParties} parties${sum.archivedOwedParties ? `, ${sum.archivedOwedParties} archived (${rupee(sum.archivedOwed ?? 0)})` : ""}`} /><Kpi tone="red" label="Overdue" value={rupee(sum.overdue)} note={`${sum.overdueParties} parties`} /></>}
        {kind === "vendor" && <><Kpi tone="blue" label="You owe" value={rupee(sum.owed)} note={`${sum.owedParties} vendors${sum.archivedOwedParties ? `, ${sum.archivedOwedParties} archived (${rupee(sum.archivedOwed ?? 0)})` : ""}`} /><Kpi tone="orange" label="Due this week" value={rupee(sum.dueWeek)} note={`${sum.dueWeekBills} ${sum.dueWeekBills === 1 ? "bill" : "bills"}`} /></>}
        {kind === "agent" && <Kpi tone="orange" label="Commission due" value={rupee(sum.commissionDue)} note={`${sum.commissionAgents} agents`} />}
      </div>}
      <StkBar active={[city, agent, bal, arch].filter(Boolean).length}>
        <div className="pr-filters">
          <SearchBox value={q} onChange={setQ} placeholder="Search name, phone or GSTIN" />
          <Sel aria-label="All cities" value={city} onChange={(e) => setCity(e.target.value)}><option value="">All cities</option>{(sum?.cities ?? []).map((x) => <option key={x}>{x}</option>)}</Sel>
          {kind === "customer" && <Sel aria-label="All agents" value={agent} onChange={(e) => setAgent(e.target.value)}><option value="">All agents</option>{agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Sel>}
          {show && <Sel aria-label="Active or archived" value={arch} onChange={(e) => setArch(e.target.value)}><option value="">Active</option><option value="only">Archived</option></Sel>}
          {show && <Sel aria-label="Has balance" value={bal} onChange={(e) => setBal(e.target.value)}><option value="">Has balance</option><option value="1">Has balance only</option></Sel>}
        </div>
        <div className="flex"><Btn kind="secondary" icon="download" onClick={exp}>Export</Btn><button type="button" className="tbtn icon" aria-label="Print" onClick={() => window.print()}><Ico n="print" /></button></div>
      </StkBar>
      {error && <p className="err" role="alert">{error}</p>}
      {!items ? <Card><div className="skel" style={{ height: 160 }} aria-busy="true" /></Card> : items.length === 0 ? <Card><Empty>No {c.title.toLowerCase()} found.</Empty></Card> : (
        <Tbl cards sort={srt.sort} onSort={srt.onSort} compact={{ t: head[0]!, a: "Owes you|You owe|Commission due|Trips this month", s: "City", d: "Last bill|Customers", p: "Agent|Terms|Commission|Phone" }} min={760} head={[{ label: <input type="checkbox" aria-label="Select all" checked={sel.length === items.length} onChange={(e) => (e.target.checked ? pg.selectAll((all) => setSel(all.map((p) => p.id))) : setSel([]))} />, w: 44 }, ...head.map((h, i) => ({ label: h, right: i >= rightFrom, sortKey: i === 0 ? "name" : i === 1 && kind !== "transporter" ? "city" : h === c.owed && c.owed ? "owed" : undefined })), { label: "", w: 44 }]}>
          {srt.rows.map((p) => (
            <tr key={p.id}>
              <td><input type="checkbox" aria-label="Select row" checked={sel.includes(p.id)} onChange={(e) => setSel(e.target.checked ? [...sel, p.id] : sel.filter((x) => x !== p.id))} /></td>
              <td className="b"><Link href={`/app/parties/${p.id}${kind === "vendor" ? "?as=vendor" : ""}`}>{p.name}</Link>{p.archived && <> <Chip tone="grey">Archived</Chip></>}{show && p.phone && <div className="sub" style={{ fontWeight: 400 }}>{p.phone}</div>}</td>
              {cells(p).map((v, i) => <td key={i} className={i + 1 >= rightFrom ? "r" : undefined}>{v}</td>)}
              <td><RowMenu items={[...(p.phone ? [{ label: `Call ${p.phone}`, href: `tel:${p.phone.replace(/[^\d+]/g, "")}` }, { label: "WhatsApp", href: whatsappLink(p.phone, "") }] : []), ...(kind === "customer" && s.can("payments", "create") ? [{ label: "Receive payment", href: `/app/payments/new?partyId=${p.id}` }] : []), ...(kind === "customer" && s.can("sales", "create") ? [{ label: "New invoice", href: `/app/invoices/new?partyId=${p.id}` }] : []), ...(kind === "vendor" && s.can("payments", "create") ? [{ label: "Make payment", href: `/app/payments/new?kind=payment&partyId=${p.id}` }] : []), ...(kind === "agent" && p.commissionDue > 0 ? [{ label: "Pay commission / statement", href: `/app/parties/${p.id}` }] : []), ...(s.can("parties", "edit") ? [{ label: "Edit", href: `/app/parties/${p.id}/edit` }] : [{ label: "Open", href: `/app/parties/${p.id}` }]), ...(s.can("parties", "delete") ? [{ label: "Delete", danger: true, onClick: () => setDrop({ id: p.id, name: p.name }) }] : [])]} /></td>
            </tr>
          ))}
        </Tbl>
      )}
      {pick.length > 0 && <p className="sub">{pick.length} selected{s.can("parties", "delete") && <> <Btn kind="secondary" onClick={() => setBulk(true)}>Delete {pick.length} selected</Btn></>}</p>}
      {drop && <DeleteParty tid={s.team.id} id={drop.id} name={drop.name} onClose={() => setDrop(null)} onDone={() => { setDrop(null); void run(); }} />}
      {bulk && <BulkDelete title={`Delete ${pick.length} ${pick.length === 1 ? c.one : c.title.toLowerCase()}?`} noun={c.one} items={pick.map((p) => ({ id: p.id, name: p.name }))} check={async (id) => (await parties.deleteCheck(s.team.id, id)).blockers} remove={(id) => parties.remove(s.team.id, id)} hint="Those with documents, balances or open orders are left alone." onClose={() => setBulk(false)} onDone={() => { setSel([]); void run(); }} />}
      {pg.node}
    </>
  );
}
