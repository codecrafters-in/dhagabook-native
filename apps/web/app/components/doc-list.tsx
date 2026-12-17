"use client";
import { usePager } from "./pager";
import { Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { SalesDocItem } from "@dhagabook/shared";
import { ApiError, parties, sales, type DocFilter } from "../lib/api";
import { downloadCsv } from "../lib/csv";
import { Btn, Empty, ListToolbar, PageHead, exportItems, TabsBar, Tbl, SkelRows, type SortState } from "./ds";
import { useDebounced } from "./use-debounced";
import { FilterMenu, MultiFilter, PERIODS_CUSTOM, periodRange, useParties, type Period } from "./sales-bits";
import { useSession } from "../app/session";
import { BulkDelete } from "./delete-flow";
import { BulkPay } from "./bulk-pay";

export interface ListCfg {
  kind: "invoice" | "quotation" | "order" | "credit_note" | "bill";
  title: string; sub: string; searchPh: string; empty: string;
  newLabel?: string; newHref?: string; extra?: ReactNode;
  tabs?: { id: string; label: string; f?: Partial<DocFilter>; drafts?: boolean }[];
  who: "customer" | "vendor"; agents?: boolean; status?: { id: string; label: string; f?: Partial<DocFilter> }[]; allStatus?: string;
  head: { label: string; right?: boolean }[]; csv: string[]; /** Extra phone-card slots (RowSlots u and v) for columns this list wants visible. */ slots?: { u?: string; v?: string };
  cells: (d: SalesDocItem) => ReactNode; csvRow: (d: SalesDocItem) => (string | number)[];
  kpis?: ReactNode; canCreate: boolean;
}

/** The list screen every sales and purchase document shares: tiles, tabs, search, filters, table, row menu. */
export function DocList(props: { cfg: ListCfg; renderMenu: (d: SalesDocItem, reload: () => void) => ReactNode }) { return <Suspense><DocListInner {...props} /></Suspense>; }

/** What each heading sorts by, picked from the heading's own name. Only the rows already loaded are re-ordered. */
const SORTS: [RegExp, (d: SalesDocItem) => string | number][] = [
  [/^(invoice|quote|order|credit note|bill|po)\b/i, (d) => d.number], [/^date$/i, (d) => d.date], [/^(customer|vendor|party)$/i, (d) => d.partyName.toLowerCase()],
  [/^agent$/i, (d) => (d.agentName ?? "").toLowerCase()], [/^(due|valid till)$/i, (d) => d.dueDate ?? d.validTill ?? ""], [/^(amount|total)$/i, (d) => d.total], [/^(payment|status)$/i, (d) => d.outstanding],
];
const sortFor = (label: string) => SORTS.find(([re]) => re.test(label))?.[1];

function DocListInner({ cfg, renderMenu }: { cfg: ListCfg; renderMenu: (d: SalesDocItem, reload: () => void) => ReactNode }) {
  const s = useSession();
  // Tab, search, period and filters live in the address, so Back from a document returns to the same list.
  const sp = useSearchParams(), path = usePathname();
  const init = (k: string, d: string) => sp.get(k) ?? d;
  const [tab, setTab] = useState(init("tab", cfg.tabs?.[0]?.id ?? "all"));
  const [q, setQ] = useState(init("q", "")); const dq = useDebounced(q, 250);
  const [period, setPeriod] = useState<Period>(init("period", "month") as Period), [cFrom, setCFrom] = useState(init("from", "")), [cTo, setCTo] = useState(init("to", ""));
  const [party, setParty] = useState(init("party", "all")), [agent, setAgent] = useState(init("agent", "all")), [status, setStatus] = useState(init("status", "all"));
  const [sort, setSort] = useState<SortState | null>(null);
  useEffect(() => {
    const u = new URLSearchParams();
    const put = (k: string, v: string, d: string) => { if (v && v !== d) u.set(k, v); };
    put("tab", tab, cfg.tabs?.[0]?.id ?? "all"); put("q", q.trim(), ""); put("period", period, "month"); put("from", period === "custom" ? cFrom : "", ""); put("to", period === "custom" ? cTo : "", ""); put("party", party, "all"); put("agent", agent, "all"); put("status", status, "all");
    window.history.replaceState(window.history.state, "", u.toString() ? `${path}?${u}` : path);
  }, [tab, q, period, cFrom, cTo, party, agent, status, path, cfg.tabs]);
  const people = useParties(cfg.who);
  const agents = useParties("agent");
  // Names of the ticked customers and agents, for the filter chips under the toolbar (also for ones found by typing).
  const [names, setNames] = useState<Record<string, string>>({ none: "Direct (no agent)" });
  const noteNames = (o: { id: string; label: string }[]) => setNames((n) => { const m = { ...n }; for (const x of o) m[x.id] = x.label; return m; });
  useEffect(() => { noteNames(people.map((p) => ({ id: p.id, label: p.name }))); noteNames(agents.map((p) => ({ id: p.id, label: p.name }))); }, [people, agents]);
  useEffect(() => { // a filter restored from the address bar: look up the names we do not have yet
    for (const id of [...party.split(","), ...agent.split(",")]) if (id && id !== "all" && id !== "none" && !names[id]) void parties.get(s.team.id, id).then((d) => noteNames([{ id, label: d.name }]), () => undefined);
  }, [party, agent]);
  const find = (kind: string) => (q: string) => parties.search(s.team.id, q, kind).then((r) => r.map((p) => ({ id: p.id, label: p.name })));
  const ids = (v: string) => (v === "all" || !v ? [] : v.split(","));
  const drop = (v: string, id: string) => { const r = ids(v).filter((x) => x !== id); return r.length ? r.join(",") : "all"; };
  const [items, setItems] = useState<SalesDocItem[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState<string>();
  const [sel, setSel] = useState<Set<string>>(new Set());
  const seen = useRef<SalesDocItem[]>([]); // every row loaded so far, for Select all
  const [tick, setTick] = useState(0), [bulk, setBulk] = useState(false);
  const gen = useRef(0); // each fresh load (new tab, search or filter) starts a new generation: answers from an older one are dropped, so rows of the previous tab are never appended
  const cfgRef = useRef(cfg); cfgRef.current = cfg; // the page builds cfg anew on every render; a new identity must not reload the list and clear the ticks
  const load = useCallback((cursor?: string) => {
    const cfg = cfgRef.current;
    const mine = cursor ? gen.current : ++gen.current;
    const t = cfg.tabs?.find((x) => x.id === tab);
    const st = cfg.status?.find((x) => x.id === status);
    const f: DocFilter = { kind: cfg.kind, q: dq.trim() || undefined, ...periodRange(period, new Date(), { from: cFrom, to: cTo }), partyId: party === "all" ? undefined : party, agentId: agent === "all" ? undefined : agent, book: "gst", ...t?.f, ...st?.f, cursor };
    if (t?.drafts) { delete f.from; delete f.to; }
    const run = t?.drafts && (cfg.kind === "invoice" || cfg.kind === "bill") ? sales.drafts.list(s.team.id, cfg.kind, dq.trim()) : sales.list(s.team.id, f);
    const merge = (old: SalesDocItem[], add: SalesDocItem[]) => { const have = new Set(old.map((r) => r.id)); return [...old, ...add.filter((r) => !have.has(r.id))]; };
    return run.then((p) => { if (mine !== gen.current) return null; seen.current = cursor ? merge(seen.current, p.items) : p.items; setItems((c) => (cursor && c ? merge(c, p.items) : p.items)); setNext(p.nextCursor); setError(undefined); return p.nextCursor; }, (e) => { if (mine === gen.current) setError(e instanceof ApiError ? e.message : "Could not load. Try again."); return null; });
  }, [s.team.id, tab, dq, period, cFrom, cTo, party, agent, status]);
  useEffect(() => { setItems(null); setNext(null); setSel(new Set()); void load(); }, [load, tick]);

  // Select all means all of them: load the rest of the list first, then tick every row.
  const pickAll = async (on: boolean) => {
    if (!on) return setSel(new Set());
    for (let c = next; c; ) c = (await load(c)) ?? null;
    setSel(new Set(seen.current.map((r) => r.id)));
  };
  const rows = (() => {
    const base = items ?? [];
    const by = sort ? sortFor(sort.key) : undefined;
    if (!by) return base;
    return [...base].sort((a, b) => { const x = by(a), y = by(b); const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "en", { numeric: true }); return sort!.dir === "asc" ? c : -c; });
  })();
  const pg = usePager(rows, !!next, () => (next ? load(next) : undefined));
  const allOn = rows.length > 0 && rows.every((r) => sel.has(r.id));
  // Export covers everything the filters match, not just the pages loaded so far.
  const exportCsv = async () => {
    for (let c = next; c; ) c = (await load(c)) ?? null;
    const all = seen.current.length ? seen.current : rows;
    downloadCsv(`${cfg.csv[0]!.toLowerCase()}s.csv`, [cfg.csv, ...(sel.size ? all.filter((r) => sel.has(r.id)) : all).map(cfg.csvRow)]);
  };
  const cols = cfg.head.length + 2;
  const nFil = [period !== "month" && !cfg.tabs?.find((x) => x.id === tab)?.drafts, party !== "all", agent !== "all", status !== "all"].filter(Boolean).length;
  const slots = { t: "Customer|Vendor|Party", a: "Amount|Total", s: cfg.head[0]!.label, d: "Date", p: "Payment|Status", ...cfg.slots };
  const draftsTab = !!cfg.tabs?.find((x) => x.id === tab)?.drafts;
  const mod = cfg.who === "vendor" ? "purchase" : "sales";
  // Documents that are already cancelled have nothing left to cancel.
  const pickedDocs = rows.filter((r) => sel.has(r.id) && (draftsTab || r.status !== "cancelled"));
  const canBulk = s.can(mod, "delete") && cfg.kind !== "credit_note" && pickedDocs.length > 0;
  const keeps = cfg.kind === "invoice" || cfg.kind === "bill";
  const verb = keeps && !draftsTab ? "Cancel" : "Delete";
  const router = useRouter();
  const [paying, setPaying] = useState(false);
  const payable = keeps && !draftsTab && s.can("payments", "create") ? pickedDocs.filter((r) => r.outstanding > 0) : [];
  return (
    <>
      <PageHead title={cfg.title} sub={cfg.sub} primary={cfg.newHref ? { label: cfg.newLabel ?? "New", href: cfg.newHref, hidden: !cfg.canCreate } : undefined} more={exportItems(rows.length ? () => void exportCsv() : undefined)}>
        {cfg.extra}
      </PageHead>
      {cfg.kpis}
      {cfg.tabs && <TabsBar items={cfg.tabs} value={tab} onChange={setTab} />}
      <ListToolbar search={{ value: q, onChange: setQ, placeholder: cfg.searchPh }} active={nFil} onClear={() => { setPeriod("month"); setCFrom(""); setCTo(""); setParty("all"); setAgent("all"); setStatus("all"); }}
        filters={<>
          {!draftsTab && <FilterMenu label="Period" value={period} options={PERIODS_CUSTOM} onChange={(v) => setPeriod(v as Period)} />}
          {period === "custom" && !draftsTab && <span className="flex" style={{ gap: 6 }}><input type="date" aria-label="From date" value={cFrom} max={cTo || undefined} onChange={(e) => setCFrom(e.target.value)} /><input type="date" aria-label="To date" value={cTo} min={cFrom || undefined} onChange={(e) => setCTo(e.target.value)} /></span>}
          <MultiFilter label={cfg.who === "vendor" ? "All vendors" : "All customers"} noun={cfg.who === "vendor" ? "vendors" : "customers"} value={party} options={people.map((p) => ({ id: p.id, label: p.name }))} onChange={setParty} search={find(cfg.who)} names={names} onSeen={noteNames} />
          {cfg.agents && <MultiFilter label="All agents" noun="agents" value={agent} options={[{ id: "none", label: "Direct (no agent)" }, ...agents.map((p) => ({ id: p.id, label: p.name }))]} onChange={setAgent} search={find("agent")} names={names} onSeen={noteNames} />}
          {cfg.status && <FilterMenu label={cfg.allStatus ?? "All status"} value={status} options={[{ id: "all", label: cfg.allStatus ?? "All status" }, ...cfg.status.map((x) => ({ id: x.id, label: x.label }))]} onChange={setStatus} />}
        </>} />
      {(ids(party).length > 0 || ids(agent).length > 0) && (
        <div className="fchips" aria-label="Filters in use">
          {ids(party).map((id) => <button type="button" key={`p${id}`} className="fchip" aria-label={`Remove ${names[id] ?? "filter"}`} onClick={() => setParty(drop(party, id))}><small>{cfg.who === "vendor" ? "Vendor" : "Customer"}</small>{names[id] ?? "…"}<span aria-hidden>×</span></button>)}
          {ids(agent).map((id) => <button type="button" key={`a${id}`} className="fchip" aria-label={`Remove ${names[id] ?? "filter"}`} onClick={() => setAgent(drop(agent, id))}><small>Agent</small>{names[id] ?? "…"}<span aria-hidden>×</span></button>)}
          <button type="button" className="lnk" onClick={() => { setParty("all"); setAgent("all"); }}>Clear customer and agent filters</button>
        </div>
      )}
      {sel.size > 0 && (pickedDocs.length > 0 || payable.length > 0) && <div className="selbar" role="status" aria-label="Selected rows">
        <span><b>{sel.size}</b> selected</span>
        {pickedDocs.length > 0 && !draftsTab && cfg.newHref && <Btn kind="secondary" onClick={() => router.push(`${cfg.newHref!.replace(/\/new$/, "")}/${pickedDocs[0]!.id}/print?ids=${pickedDocs.map((x) => x.id).join(",")}`)}>Print or PDF of {pickedDocs.length}</Btn>}
        {payable.length > 0 && <Btn kind="secondary" onClick={() => setPaying(true)}>{cfg.kind === "bill" ? "Pay" : "Receive payment on"} {payable.length}</Btn>}
        {canBulk && <Btn kind="secondary" className="bulk" onClick={() => setBulk(true)}>{verb} {pickedDocs.length} selected</Btn>}
        <span className="sp" /><button type="button" className="lnk" onClick={() => setSel(new Set())}>Clear</button>
      </div>}
      {error && <p className="err" role="alert">{error}</p>}
      <Tbl cards compact={slots} min={680} head={[{ label: <input type="checkbox" aria-label="Select all" checked={allOn} onChange={(e) => void pickAll(e.target.checked)} />, w: 44 }, ...cfg.head.map((h) => ({ label: h.label, right: h.right, sortKey: sortFor(h.label) ? h.label : undefined })), { label: "", w: 56 }]} sort={sort} onSort={(k) => setSort((c) => (c?.key === k ? (c.dir === "asc" ? { key: k, dir: "desc" } : null) : { key: k, dir: "asc" }))}>
        {items === null && !error ? <SkelRows cols={cols} />
          : rows.length === 0 ? <tr><td colSpan={cols}><Empty>{cfg.tabs?.find((x) => x.id === tab)?.drafts ? "No drafts. A bill you save without confirming shows up here." : q || party !== "all" || status !== "all" ? "Nothing matches these filters." : cfg.empty}</Empty></td></tr>
          : pg.view.map((r) => (
            <tr key={r.id}>
              <td className="chkc"><input type="checkbox" aria-label="Select row" checked={sel.has(r.id)} onChange={(e) => setSel((c) => { const n = new Set(c); if (e.target.checked) n.add(r.id); else n.delete(r.id); return n; })} /></td>
              {cfg.cells(r)}
              {renderMenu(r, () => setTick((t) => t + 1))}
            </tr>))}
      </Tbl>
      {pg.node}
      {paying && <BulkPay docs={payable} bill={cfg.kind === "bill"} onClose={() => setPaying(false)} onDone={() => { setPaying(false); setSel(new Set()); void load(); }} />}
      {bulk && <BulkDelete title={`${verb} ${pickedDocs.length} ${pickedDocs.length === 1 ? "document" : "documents"}?`} noun="document" needReason={!draftsTab}
        hint={keeps && !draftsTab ? `A cancelled number stays in your records as Cancelled. Stock and balances are corrected.${cfg.kind === "invoice" ? " Receipts and other papers linked to an invoice are cancelled with it." : ""}` : undefined}
        items={pickedDocs.map((d) => ({ id: d.id, name: d.number === "Draft" || draftsTab ? `Draft for ${d.partyName}` : d.number }))}
        check={async (id) => (draftsTab || cfg.kind === "invoice" ? [] : (await sales.deleteCheck(s.team.id, id)).blockers)}
        remove={async (id, reason) => {
          if (draftsTab) await sales.drafts.remove(s.team.id, cfg.kind as "invoice" | "bill", id);
          else if (cfg.kind === "invoice") { const plan = await sales.undoCheck(s.team.id, id); if (plan.items.length > 1) await sales.undo(s.team.id, id, reason); else await sales.cancel(s.team.id, id, reason); } // the same rules as the single Cancel dialog: receipts and other linked papers are cancelled with it
          else await sales.cancel(s.team.id, id, reason);
        }}
        onClose={() => setBulk(false)} onDone={() => setTick((t) => t + 1)} />}
    </>
  );
}
