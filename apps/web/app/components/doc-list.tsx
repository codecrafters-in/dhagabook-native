"use client";
import { usePager } from "./pager";
import { Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { SalesDocItem } from "@dhagabook/shared";
import { ApiError, sales, type DocFilter } from "../lib/api";
import { downloadCsv } from "../lib/csv";
import { Btn, Empty, Fab, Ico, LinkBtn, PageHead, SearchBox, TabsBar, Tbl, SkelRows, type SortState } from "./ds";
import { useDebounced } from "./use-debounced";
import { FilterMenu, PERIODS_CUSTOM, periodRange, useParties, type Period } from "./sales-bits";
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
/** The sales stages, one tap apart on every sales list (and on a phone, where the menu is three taps deep). */
const SALES_NAV = [{ kind: "quotation", label: "Quotes", href: "/app/sales-docs?type=quote" }, { kind: "order", label: "Orders", href: "/app/sales-docs?type=order" }, { kind: "invoice", label: "Invoices", href: "/app/sales-docs?type=invoice" }, { kind: "credit_note", label: "Returns", href: "/app/credit-notes" }, { kind: "pos", label: "POS", href: "/app/pos" }] as const;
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
      <PageHead title={cfg.title} sub={cfg.sub}>
        {cfg.extra}
        {cfg.canCreate && cfg.newHref && <LinkBtn href={cfg.newHref} icon="plus" className="hide-sm">{cfg.newLabel}</LinkBtn>}
      </PageHead>
      {SALES_NAV.some((x) => x.kind === cfg.kind) && <div className="pills" role="group" aria-label="Sales documents" style={{ marginBottom: 12 }}>{SALES_NAV.map((x) => <button type="button" key={x.href} aria-pressed={x.kind === cfg.kind} onClick={() => router.push(x.href)}>{x.label}</button>)}</div>}
      {cfg.canCreate && cfg.newHref && <Fab href={cfg.newHref} label={cfg.newLabel ?? "New"} />}
      {cfg.kpis}
      {cfg.tabs && <TabsBar items={cfg.tabs} value={tab} onChange={setTab} />}
      <div className={`po-tools dl${fopen ? " fopen" : ""}`}>
        <div className="grp">
          <SearchBox value={q} onChange={setQ} placeholder={cfg.searchPh} width={300} />
          <button type="button" className="tbtn fil-btn" aria-expanded={fopen} onClick={() => setFopen((o) => !o)}>Filters{nFil ? ` (${nFil})` : ""}{fopen ? " ▴" : " ▾"}</button>
          <div className={`fil${fopen ? " open" : ""}`}>
          {!cfg.tabs?.find((x) => x.id === tab)?.drafts && <FilterMenu label="Period" value={period} options={PERIODS_CUSTOM} onChange={(v) => setPeriod(v as Period)} />}
          {period === "custom" && !cfg.tabs?.find((x) => x.id === tab)?.drafts && <span className="flex" style={{ gap: 6 }}><input type="date" aria-label="From date" value={cFrom} max={cTo || undefined} onChange={(e) => setCFrom(e.target.value)} /><input type="date" aria-label="To date" value={cTo} min={cFrom || undefined} onChange={(e) => setCTo(e.target.value)} /></span>}
          <FilterMenu label={cfg.who === "vendor" ? "All vendors" : "All customers"} value={party} options={[{ id: "all", label: cfg.who === "vendor" ? "All vendors" : "All customers" }, ...people.map((p) => ({ id: p.id, label: p.name }))]} onChange={setParty} />
          {cfg.agents && <FilterMenu label="All agents" value={agent} options={[{ id: "all", label: "All agents" }, { id: "none", label: "Direct" }, ...agents.map((p) => ({ id: p.id, label: p.name }))]} onChange={setAgent} />}
          {cfg.status && <FilterMenu label={cfg.allStatus ?? "All status"} value={status} options={[{ id: "all", label: cfg.allStatus ?? "All status" }, ...cfg.status.map((x) => ({ id: x.id, label: x.label }))]} onChange={setStatus} />}
          </div>
        </div>
        <div className="grp">
          {pickedDocs.length > 0 && !draftsTab && cfg.newHref && <Btn kind="secondary" onClick={() => router.push(`${cfg.newHref!.replace(/\/new$/, "")}/${pickedDocs[0]!.id}/print?ids=${pickedDocs.map((x) => x.id).join(",")}`)}>Print or PDF of {pickedDocs.length}</Btn>}
          {payable.length > 0 && <Btn kind="secondary" onClick={() => setPaying(true)}>{cfg.kind === "bill" ? "Pay" : "Receive payment on"} {payable.length}</Btn>}
          {canBulk && <Btn kind="secondary" className="bulk" onClick={() => setBulk(true)}>{verb} {pickedDocs.length} selected</Btn>}
          <Btn kind="secondary" icon="download" onClick={() => void exportCsv()} disabled={rows.length === 0}>Export</Btn>
          <button type="button" className="tbtn icon" aria-label="Print" onClick={() => window.print()}><Ico n="print" size={20} /></button>
        </div>
      </div>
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
