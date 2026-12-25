"use client";
import { useSort } from "../../../components/use-sort";
import { usePager } from "../../../components/pager";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { whatsappLink, type PartyKind, type PartyRow, type PartySummary } from "@dhagabook/shared";
import { ApiError, parties } from "../../../lib/api";
import { downloadCsv } from "../../../lib/csv";
import { useDebounced } from "../../../components/use-debounced";
import { Btn, Card, Chip, Empty, Kpi, ListToolbar, PageHead, exportItems, Sel, Tbl, ListSkel } from "../../../components/ds";
import { Modal, RowMenu } from "../../../components/acct-ui";
import { DeleteParty } from "../../../components/delete-party";
import { BulkDelete } from "../../../components/delete-flow";
import { useSession } from "../../session";
import { maskGstin, rupee, shortDate } from "./fmt";
import { FilterMenu, MultiFilter } from "../../../components/sales-bits";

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
  const [sel, setSel] = useState<string[]>([]), [remind, setRemind] = useState<{ i: number } | null>(null), [assign, setAssign] = useState(false), [agentPick, setAgentPick] = useState(""), [bulkMsg, setBulkMsg] = useState<string>(), [bulkBusy, setBulkBusy] = useState(false), [drop, setDrop] = useState<{ id: string; name: string } | null>(null), [bulk, setBulk] = useState(false);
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
    : ["Transporter", "City", "GSTIN", "Phone", "Usually delivers to", "Last used", "E-way bills this month"];
  const srt = useSort(pg.view, { name: (p) => p.name, city: (p) => p.city ?? "", owed: (p) => (kind === "vendor" ? p.owe : p.owes) });
  const rightFrom = kind === "customer" || kind === "vendor" ? 4 : kind === "agent" ? 3 : 6;
  /** A party that is both customer and vendor shows one net position: what they owe us against what we owe them. */
  const dual = (p: PartyRow, mine: number) => (p.kinds.includes("customer") && p.kinds.includes("vendor") && p.owes > 0 && p.owe > 0 ? `${rupee(mine)} (net ${p.owes >= p.owe ? "they owe you" : "you owe"} ${rupee(Math.abs(p.owes - p.owe))})` : rupee(mine));
  const cells = (p: PartyRow): string[] => kind === "customer" ? [p.city || "–", maskGstin(p.gstin), p.agentName || "Direct", dual(p, p.owes), shortDate(p.lastBill)]
    : kind === "vendor" ? [p.city || "–", maskGstin(p.gstin), p.creditDays ? `Net ${p.creditDays}` : "Immediate", dual(p, p.owe), shortDate(p.lastBill)]
    : kind === "agent" ? [p.city || "–", `${p.commissionRate}% on ${p.commissionBasis === "billing" ? "billing" : "payment received"}`, String(p.customers), rupee(p.salesMonth), rupee(p.commissionDue)]
    : [p.city || "–", maskGstin(p.gstin), p.phone || "–", p.destinations || "–", shortDate(p.lastUsed ?? null), String(p.ewayMonth ?? 0)];
  // A spreadsheet export carries plain numbers, the full GSTIN and empty cells, not display text.
  const csvCells = (p: PartyRow): (string | number)[] => kind === "customer" ? [p.city, p.gstin, p.agentName || "Direct", p.owes, p.lastBill ?? ""]
    : kind === "vendor" ? [p.city, p.gstin, p.creditDays, p.owe, p.lastBill ?? ""]
    : kind === "agent" ? [p.city, p.commissionRate, p.customers, p.salesMonth, p.commissionDue]
    : [p.city, p.gstin, p.phone, p.destinations ?? "", p.lastUsed ?? "", p.ewayMonth ?? 0];
  const exp = () => downloadCsv(`${c.title.toLowerCase()}.csv`, [head, ...(items ?? []).map((p) => [p.name, ...csvCells(p)])]);
  const pick = sel.length ? (items ?? []).filter((p) => sel.includes(p.id)) : [];
  const exportPicked = () => downloadCsv(`${c.title.toLowerCase()}-selected.csv`, [head, ...pick.map((p) => [p.name, ...csvCells(p)])]);
  /** Customers who owe money and have a phone: the ones a reminder can go to. */
  const remindable = pick.filter((p) => p.owes > 0 && !!p.phone);
  async function archivePicked() {
    setBulkBusy(true); setBulkMsg(undefined);
    const results = await Promise.allSettled(pick.map((p) => parties.update(s.team.id, p.id, { archived: arch !== "only" })));
    const ok = results.filter((r) => r.status === "fulfilled").length;
    setBulkMsg(`${ok} ${arch === "only" ? "restored" : "archived"}${ok < pick.length ? `, ${pick.length - ok} could not be changed` : ""}.`);
    setBulkBusy(false); setSel([]); void run();
  }
  async function assignPicked() {
    setBulkBusy(true); setBulkMsg(undefined);
    const results = await Promise.allSettled(pick.map((p) => parties.update(s.team.id, p.id, { agentId: agentPick || null })));
    const ok = results.filter((r) => r.status === "fulfilled").length;
    setBulkMsg(`${agentPick ? "Agent assigned to" : "Agent removed from"} ${ok} customer${ok === 1 ? "" : "s"}${ok < pick.length ? `, ${pick.length - ok} could not be changed` : ""}.`);
    setBulkBusy(false); setAssign(false); setSel([]); void run();
  }
  return (
    <>
      <PageHead title={c.title} sub={c.sub}
        primary={{ label: `Add ${c.one}`, href: `/app/parties/new?kind=${kind}`, hidden: !s.can("parties", "create") }}
        more={[{ label: "Import", icon: "upload", href: "/app/parties/import", keep: true, hidden: !s.can("parties", "create") }, ...exportItems(exp)]} />
      {sum && <div className="kpis">
        <Kpi tone="green" label={c.title} value={sum.count} note={kind === "customer" ? `${sum.business} business, ${sum.retail} retail` : kind === "vendor" ? "active this year" : kind === "agent" ? "active" : "saved"} testId="kpi-count" />
        {kind === "customer" && <><Kpi tone="blue" label="Owe you" value={rupee(sum.owed)} note={`${sum.owedParties} parties${sum.archivedOwedParties ? `, ${sum.archivedOwedParties} archived (${rupee(sum.archivedOwed ?? 0)})` : ""}`} /><Kpi tone="red" label="Overdue" value={rupee(sum.overdue)} note={`${sum.overdueParties} parties`} /></>}
        {kind === "vendor" && <><Kpi tone="blue" label="You owe" value={rupee(sum.owed)} note={`${sum.owedParties} vendors${sum.archivedOwedParties ? `, ${sum.archivedOwedParties} archived (${rupee(sum.archivedOwed ?? 0)})` : ""}`} /><Kpi tone="orange" label="Due this week" value={rupee(sum.dueWeek)} note={`${sum.dueWeekBills} ${sum.dueWeekBills === 1 ? "bill" : "bills"}`} /></>}
        {kind === "agent" && <Kpi tone="orange" label="Commission due" value={rupee(sum.commissionDue)} note={`${sum.commissionAgents} agents`} />}
      </div>}
      <ListToolbar search={{ value: q, onChange: setQ, placeholder: "Search name, phone or GSTIN" }} active={[city, agent, bal, arch].filter(Boolean).length} onClear={() => { setCity(""); setAgent(""); setBal(""); setArch(""); }}
        filters={<>
          <MultiFilter label="All cities" sep="|" value={city || "all"} options={(sum?.cities ?? []).map((x) => ({ id: x, label: x }))} onChange={(v) => setCity(v === "all" ? "" : v)} />
          {kind === "customer" && <MultiFilter label="All agents" value={agent || "all"} options={[{ id: "none", label: "Direct (no agent)" }, ...agents.map((a) => ({ id: a.id, label: a.name }))]} onChange={(v) => setAgent(v === "all" ? "" : v)} />}
          {show && <FilterMenu label="Active" value={arch || "active"} options={[{ id: "active", label: "Active" }, { id: "only", label: "Archived" }]} onChange={(v) => setArch(v === "only" ? "only" : "")} />}
          {show && <FilterMenu label="Has balance" value={bal || "any"} options={[{ id: "any", label: "Has balance" }, { id: "1", label: "Has balance only" }]} onChange={(v) => setBal(v === "1" ? "1" : "")} />}
        </>} />
      {bulkMsg && <p className="ok" role="status">{bulkMsg}</p>}
      {pick.length > 0 && <div className="selbar sel-sticky" role="status" aria-label="Selected rows">
        <span><b>{pick.length}</b> selected</span>
        <Btn kind="secondary" icon="download" onClick={exportPicked}>Export selected</Btn>
        {kind === "customer" && remindable.length > 0 && <Btn kind="secondary" onClick={() => setRemind({ i: 0 })}>Send reminder ({remindable.length})</Btn>}
        {kind === "customer" && s.can("parties", "edit") && <Btn kind="secondary" onClick={() => { setAgentPick(""); setAssign(true); }}>Assign agent</Btn>}
        {show && s.can("parties", "edit") && <Btn kind="secondary" busy={bulkBusy} onClick={() => void archivePicked()}>{arch === "only" ? "Restore" : "Archive"}</Btn>}
        {s.can("parties", "delete") && <RowMenu label="More actions" items={[{ label: `Delete ${pick.length} selected`, danger: true, onClick: () => setBulk(true) }]} />}
        <span className="sp" /><button type="button" className="lnk" onClick={() => setSel([])}>Clear</button>
      </div>}
      {error && <p className="err" role="alert">{error}</p>}
      {!items ? <ListSkel cols={[4,26,16,12,14,14,10]} /> : items.length === 0 ? <Card><Empty icon="users" add={{ label: `Add ${/^[aeiou]/i.test(c.one) ? "an" : "a"} ${c.one}`, href: `/app/parties/new?kind=${kind}`, hidden: !!(q || city || agent || bal || arch) || !s.can("parties", "create") }}>No {c.title.toLowerCase()} {q || city || agent || bal || arch ? "found" : "yet"}.</Empty></Card> : (
        <Tbl cards sort={srt.sort} onSort={srt.onSort} compact={{ t: head[0]!, a: "Owes you|You owe|Commission due|E-way bills this month", s: "City", d: "Last bill|Customers", p: "Agent|Terms|Commission|Phone" }} min={760} head={[{ label: <input type="checkbox" aria-label="Select all" checked={sel.length === items.length} onChange={(e) => (e.target.checked ? pg.selectAll((all) => setSel(all.map((p) => p.id))) : setSel([]))} />, w: 44 }, ...head.map((h, i) => ({ label: h, right: i >= rightFrom, sortKey: i === 0 ? "name" : i === 1 && kind !== "transporter" ? "city" : h === c.owed && c.owed ? "owed" : undefined })), { label: "", w: 44 }]}>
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
      {assign && <Modal title={`Assign an agent to ${pick.length} customer${pick.length === 1 ? "" : "s"}`} onClose={() => setAssign(false)} footer={<><Btn kind="secondary" onClick={() => setAssign(false)}>Cancel</Btn><Btn busy={bulkBusy} onClick={() => void assignPicked()}>Save</Btn></>}>
        <Sel label="Agent" value={agentPick} onChange={(e) => setAgentPick(e.target.value)}><option value="">No agent (direct)</option>{agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Sel>
      </Modal>}
      {remind && (() => {
        const r = remindable[remind.i];
        const msg = r ? `Dear ${r.name}, a gentle reminder: ${rupee(r.owes)} is due. Please arrange the payment. Thank you.` : "";
        return <Modal title={`Reminders, ${Math.min(remind.i + 1, remindable.length)} of ${remindable.length}`} onClose={() => setRemind(null)} footer={<><Btn kind="secondary" onClick={() => setRemind(null)}>Stop</Btn>{r && <Btn kind="secondary" onClick={() => setRemind({ i: remind.i + 1 })}>Skip</Btn>}</>}>
          {!r ? <><p style={{ margin: 0 }}>All done. {remindable.length} reminder{remindable.length === 1 ? "" : "s"} opened.</p><Btn onClick={() => setRemind(null)}>Close</Btn></> : <>
            <p style={{ margin: 0 }}><b>{r.name}</b>, {r.phone}</p>
            <p className="hint" style={{ margin: "6px 0" }}>{msg}</p>
            <a className="btn" target="_blank" rel="noreferrer" href={whatsappLink(r.phone, msg)} onClick={() => setRemind({ i: remind.i + 1 })}>Open WhatsApp and go to next</a>
          </>}
        </Modal>;
      })()}
      {drop && <DeleteParty tid={s.team.id} id={drop.id} name={drop.name} onClose={() => setDrop(null)} onDone={() => { setDrop(null); void run(); }} />}
      {bulk && <BulkDelete title={`Delete ${pick.length} ${pick.length === 1 ? c.one : c.title.toLowerCase()}?`} noun={c.one} items={pick.map((p) => ({ id: p.id, name: p.name }))} check={async (id) => (await parties.deleteCheck(s.team.id, id)).blockers} remove={(id) => parties.remove(s.team.id, id)} hint="Those with documents, balances or open orders are left alone." onClose={() => setBulk(false)} onDone={() => { setSel([]); void run(); }} />}
      {pg.node}
    </>
  );
}
