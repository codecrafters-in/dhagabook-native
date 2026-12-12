"use client";
import { usePager } from "./pager";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { SalesDocItem } from "@dhagabook/shared";
import { ApiError, sales, type DocFilter } from "../lib/api";
import { downloadCsv } from "../lib/csv";
import { Btn, Empty, Fab, Ico, LinkBtn, PageHead, SearchBox, TabsBar, Tbl, SkelRows } from "./ds";
import { useDebounced } from "./use-debounced";
import { FilterMenu, PERIODS, periodRange, useParties, type Period } from "./sales-bits";
import { useSession } from "../app/session";
import { BulkDelete } from "./delete-flow";

export interface ListCfg {
  kind: "invoice" | "quotation" | "order" | "credit_note" | "bill";
  title: string; sub: string; searchPh: string; empty: string;
  newLabel?: string; newHref?: string; extra?: ReactNode;
  tabs?: { id: string; label: string; f?: Partial<DocFilter>; drafts?: boolean }[];
  who: "customer" | "vendor"; agents?: boolean; status?: { id: string; label: string; f?: Partial<DocFilter> }[]; allStatus?: string;
  head: { label: string; right?: boolean }[]; csv: string[];
  cells: (d: SalesDocItem) => ReactNode; csvRow: (d: SalesDocItem) => (string | number)[];
  kpis?: ReactNode; canCreate: boolean;
}

/** The list screen every sales and purchase document shares: tiles, tabs, search, filters, table, row menu. */
export function DocList({ cfg, renderMenu }: { cfg: ListCfg; renderMenu: (d: SalesDocItem, reload: () => void) => ReactNode }) {
  const s = useSession();
  const [tab, setTab] = useState(cfg.tabs?.[0]?.id ?? "all");
  const [q, setQ] = useState(""); const dq = useDebounced(q, 250);
  const [period, setPeriod] = useState<Period>("month");
  const [party, setParty] = useState("all"), [agent, setAgent] = useState("all"), [status, setStatus] = useState("all");
  const people = useParties(cfg.who);
  const agents = useParties("agent");
  const [items, setItems] = useState<SalesDocItem[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState<string>();
  const [sel, setSel] = useState<Set<string>>(new Set());
  const seen = useRef<SalesDocItem[]>([]); // every row loaded so far, for Select all
  const [tick, setTick] = useState(0), [bulk, setBulk] = useState(false), [fopen, setFopen] = useState(false);
  const gen = useRef(0); // each fresh load (new tab, search or filter) starts a new generation: answers from an older one are dropped, so rows of the previous tab are never appended
  const cfgRef = useRef(cfg); cfgRef.current = cfg; // the page builds cfg anew on every render; a new identity must not reload the list and clear the ticks
  const load = useCallback((cursor?: string) => {
    const cfg = cfgRef.current;
    const mine = cursor ? gen.current : ++gen.current;
    const t = cfg.tabs?.find((x) => x.id === tab);
    const st = cfg.status?.find((x) => x.id === status);
    const f: DocFilter = { kind: cfg.kind, q: dq.trim() || undefined, ...periodRange(period), partyId: party === "all" ? undefined : party, agentId: agent === "all" ? undefined : agent, book: "gst", ...t?.f, ...st?.f, cursor };
    if (t?.drafts) { delete f.from; delete f.to; }
    const run = t?.drafts && (cfg.kind === "invoice" || cfg.kind === "bill") ? sales.drafts.list(s.team.id, cfg.kind, dq.trim()) : sales.list(s.team.id, f);
    const merge = (old: SalesDocItem[], add: SalesDocItem[]) => { const have = new Set(old.map((r) => r.id)); return [...old, ...add.filter((r) => !have.has(r.id))]; };
    return run.then((p) => { if (mine !== gen.current) return null; seen.current = cursor ? merge(seen.current, p.items) : p.items; setItems((c) => (cursor && c ? merge(c, p.items) : p.items)); setNext(p.nextCursor); setError(undefined); return p.nextCursor; }, (e) => { if (mine === gen.current) setError(e instanceof ApiError ? e.message : "Could not load. Try again."); return null; });
  }, [s.team.id, tab, dq, period, party, agent, status]);
  useEffect(() => { setItems(null); setNext(null); setSel(new Set()); void load(); }, [load, tick]);

  // Select all means all of them: load the rest of the list first, then tick every row.
  const pickAll = async (on: boolean) => {
    if (!on) return setSel(new Set());
    for (let c = next; c; ) c = (await load(c)) ?? null;
    setSel(new Set(seen.current.map((r) => r.id)));
  };
  const rows = items ?? [];
  const pg = usePager(rows, !!next, () => (next ? load(next) : undefined));
  const allOn = rows.length > 0 && rows.every((r) => sel.has(r.id));
  const exportCsv = () => downloadCsv(`${cfg.csv[0]!.toLowerCase()}s.csv`, [cfg.csv, ...(sel.size ? rows.filter((r) => sel.has(r.id)) : rows).map(cfg.csvRow)]);
  const cols = cfg.head.length + 2;
  const nFil = [period !== "month" && !cfg.tabs?.find((x) => x.id === tab)?.drafts, party !== "all", agent !== "all", status !== "all"].filter(Boolean).length;
  const slots = { t: "Customer|Vendor|Party", a: "Amount|Total", s: cfg.head[0]!.label, d: "Date", p: "Payment|Status" };
  const draftsTab = !!cfg.tabs?.find((x) => x.id === tab)?.drafts;
  const mod = cfg.who === "vendor" ? "purchase" : "sales";
  // Documents that are already cancelled have nothing left to cancel.
  const pickedDocs = rows.filter((r) => sel.has(r.id) && (draftsTab || r.status !== "cancelled"));
  const canBulk = s.can(mod, "delete") && cfg.kind !== "credit_note" && pickedDocs.length > 0;
  const keeps = cfg.kind === "invoice" || cfg.kind === "bill";
  const verb = keeps && !draftsTab ? "Cancel" : "Delete";
  return (
    <>
      <PageHead title={cfg.title} sub={cfg.sub}>
        {cfg.extra}
        {cfg.canCreate && cfg.newHref && <LinkBtn href={cfg.newHref} icon="plus" className="hide-sm">{cfg.newLabel}</LinkBtn>}
      </PageHead>
      {cfg.canCreate && cfg.newHref && <Fab href={cfg.newHref} label={cfg.newLabel ?? "New"} />}
      {cfg.kpis}
      {cfg.tabs && <TabsBar items={cfg.tabs} value={tab} onChange={setTab} />}
      <div className={`po-tools dl${fopen ? " fopen" : ""}`}>
        <div className="grp">
          <SearchBox value={q} onChange={setQ} placeholder={cfg.searchPh} width={300} />
          <button type="button" className="tbtn fil-btn" aria-expanded={fopen} onClick={() => setFopen((o) => !o)}>Filters{nFil ? ` (${nFil})` : ""}{fopen ? " ▴" : " ▾"}</button>
          <div className={`fil${fopen ? " open" : ""}`}>
          {!cfg.tabs?.find((x) => x.id === tab)?.drafts && <FilterMenu label="Period" value={period} options={PERIODS} onChange={(v) => setPeriod(v as Period)} />}
          <FilterMenu label={cfg.who === "vendor" ? "All vendors" : "All customers"} value={party} options={[{ id: "all", label: cfg.who === "vendor" ? "All vendors" : "All customers" }, ...people.map((p) => ({ id: p.id, label: p.name }))]} onChange={setParty} />
          {cfg.agents && <FilterMenu label="All agents" value={agent} options={[{ id: "all", label: "All agents" }, { id: "none", label: "Direct" }, ...agents.map((p) => ({ id: p.id, label: p.name }))]} onChange={setAgent} />}
          {cfg.status && <FilterMenu label={cfg.allStatus ?? "All status"} value={status} options={[{ id: "all", label: cfg.allStatus ?? "All status" }, ...cfg.status.map((x) => ({ id: x.id, label: x.label }))]} onChange={setStatus} />}
          </div>
        </div>
        <div className="grp">
          {canBulk && <Btn kind="secondary" className="bulk" onClick={() => setBulk(true)}>{verb} {pickedDocs.length} selected</Btn>}
          <Btn kind="secondary" icon="download" onClick={exportCsv} disabled={rows.length === 0}>Export</Btn>
          <button type="button" className="tbtn icon" aria-label="Print" onClick={() => window.print()}><Ico n="print" size={20} /></button>
        </div>
      </div>
      {error && <p className="err" role="alert">{error}</p>}
      <Tbl cards compact={slots} min={680} head={[{ label: <input type="checkbox" aria-label="Select all" checked={allOn} onChange={(e) => void pickAll(e.target.checked)} />, w: 44 }, ...cfg.head.map((h) => ({ label: h.label, right: h.right })), { label: "", w: 56 }]}>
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
      {bulk && <BulkDelete title={`${verb} ${pickedDocs.length} ${pickedDocs.length === 1 ? "document" : "documents"}?`} noun="document" needReason={!draftsTab}
        hint={keeps && !draftsTab ? "A cancelled number stays in your records as Cancelled. Stock and balances are corrected." : undefined}
        items={pickedDocs.map((d) => ({ id: d.id, name: d.number === "Draft" || draftsTab ? `Draft for ${d.partyName}` : d.number }))}
        check={async (id) => (draftsTab ? [] : (await sales.deleteCheck(s.team.id, id)).blockers)}
        remove={async (id, reason) => { if (draftsTab) await sales.drafts.remove(s.team.id, cfg.kind as "invoice" | "bill", id); else await sales.cancel(s.team.id, id, reason); }}
        onClose={() => setBulk(false)} onDone={() => setTick((t) => t + 1)} />}
    </>
  );
}
