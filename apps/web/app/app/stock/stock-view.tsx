"use client";
import { usePager } from "../../components/pager";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRowOpen } from "../../components/row-open";
import type { MasterItem, StockMoveRow, StockOverview, StockOverviewRow } from "@dhagabook/shared";
import { ADJUST_REASONS, roundQty } from "@dhagabook/shared";
import { ApiError, settings, stock } from "../../lib/api";
import { Area, Btn, Chip, Empty, Ico, Input, Kpi, PageHead, SearchBox, Sel, Swatch, TabsBar, Tbl, SkelRows, SkelBlock } from "../../components/ds";
import { Drop, Modal, ModalActions, Pick, RowMenu, dmy, downloadCsv, qty, rs } from "../../components/acct-ui";
import { useDebounced } from "../../components/use-debounced";
import { unitOf } from "../../lib/catalog";
import { useSession } from "../session";

type Hit = { variantId: string; sku: string; label: string; qty: number; unit?: string };

function AdjustModal({ godowns, godownId, variant, onClose, onDone }: { godowns: MasterItem[]; godownId?: string; variant?: Hit; onClose: () => void; onDone: () => void }) {
  const s = useSession();
  const [g, setG] = useState(godownId || godowns[0]?.id || "");
  const [hit, setHit] = useState<Hit | null>(variant ?? null);
  const [counted, setCounted] = useState(variant ? String(variant.qty) : "");
  const [reason, setReason] = useState<string>("Counting correction"), [note, setNote] = useState("");
  const [error, setError] = useState<string>(), [busy, setBusy] = useState(false);
  const sys = hit?.qty ?? 0, diff = roundQty((Number(counted) || 0) - sys);
  // The system stock must be the chosen godown's, never the all-godown total: re-read it whenever the product or the godown changes.
  const vid = hit?.variantId;
  useEffect(() => {
    if (!vid) return;
    let live = true;
    stock.variants(s.team.id, "", g, undefined, vid).then((r) => { const h = r.find((x) => x.variantId === vid); if (live && h) { setHit((cur) => (cur && cur.variantId === vid ? { ...cur, qty: h.qty } : cur)); setCounted(String(h.qty)); } }, () => undefined);
    return () => { live = false; };
  }, [vid, g, s.team.id]);
  useEffect(() => { setError(undefined); }, [hit?.variantId, counted, reason, g, note]);
  async function save() {
    if (!hit) return setError("Choose a product");
    if (counted === "" || Number(counted) < 0) return setError("Enter the counted stock");
    if (diff === 0) return setError("Counted stock is the same as the system stock");
    setBusy(true); setError(undefined);
    try { await stock.post(s.team.id, "adjust", { godownId: g, note, reason, lines: [{ variantId: hit.variantId, qty: diff }] }); onDone(); }
    catch (e) { setError(e instanceof ApiError ? e.message : "Could not save. Try again."); setBusy(false); }
  }
  return (
    <Modal title="Adjust stock" onClose={onClose} footer={<ModalActions onCancel={onClose} save="Save adjustment" busy={busy} onSave={save} />}>
      {error && <p className="err" role="alert">{error}</p>}
      <Pick label="Product" value={hit?.label ?? ""} placeholder="Search a product or colour" load={(q, sig) => stock.variants(s.team.id, q, g, sig)} text={(h) => <><span>{h.label}</span><span className="muted">{qty(h.qty)}{h.unit ? ` ${h.unit}` : ""}</span></>} onPick={(h) => { setHit(h); setCounted(String(h.qty)); }} />
      {hit && <div className="fgrid c3">
        <Input label={`System stock in ${godowns.find((x) => x.id === g)?.name ?? "this godown"}`} readOnly value={hit ? `${qty(sys)}${hit.unit ? ` ${hit.unit}` : ""}` : ""} />
        <Input label="Counted stock" type="number" min={0} step="any" inputMode="decimal" value={counted} onChange={(e) => setCounted(e.target.value)} />
        <Input label="Difference" readOnly value={hit && counted !== "" ? `${diff > 0 ? "+" : ""}${qty(diff)}${hit.unit ? ` ${hit.unit}` : ""}` : ""} />
      </div>}
      <Sel label="Reason" value={reason} onChange={(e) => setReason(e.target.value)}>{ADJUST_REASONS.map((r) => <option key={r}>{r}</option>)}</Sel>
      <Sel label="Godown" value={g} onChange={(e) => setG(e.target.value)}>{godowns.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Sel>
      <Area label="Note" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="Found one roll end in rack 4." />
    </Modal>
  );
}

function AlertModal({ row, onClose, onDone }: { row: StockOverviewRow; onClose: () => void; onDone: () => void }) {
  const s = useSession();
  const [v, setV] = useState(String(row.alertBelow)), [error, setError] = useState<string>(), [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try { await stock.setAlert(s.team.id, row.variantId, Math.max(0, roundQty(Number(v) || 0))); onDone(); } catch (e) { setError(e instanceof ApiError ? e.message : "Could not save."); setBusy(false); }
  }
  return (
    <Modal title="Alert level" onClose={onClose} footer={<ModalActions onCancel={onClose} save="Save" busy={busy} onSave={save} />}>
      <p className="sub" style={{ margin: 0 }}>{row.name}{row.colour ? `, ${row.colour}` : ""} {row.size}</p>
      <Input label={`Alert below${row.unit ? ` (${row.unit})` : ""}`} type="number" min={0} step="any" inputMode="decimal" value={v} onChange={(e) => setV(e.target.value)} hint="Only for this colour and size. Shown as Low when the stock goes under it. Use 0 to follow the level set on the product." />
      {error && <p className="err" role="alert">{error}</p>}
    </Modal>
  );
}

function HistoryModal({ row, names, onClose }: { row: StockOverviewRow; names: Map<string, string>; onClose: () => void }) {
  const s = useSession();
  const [moves, setMoves] = useState<StockMoveRow[] | null>(null);
  useEffect(() => { stock.ledger(s.team.id, row.variantId).then(setMoves, () => setMoves([])); }, [s.team.id, row.variantId]);
  return (
    <Modal title="Stock history" onClose={onClose} wide footer={<Btn kind="secondary" onClick={onClose}>Close</Btn>}>
      <p className="sub" style={{ margin: 0 }}>{row.name}{row.colour ? `, ${row.colour}` : ""} {row.size}</p>
      {!moves ? <SkelBlock /> : moves.length === 0 ? <Empty>No movements yet.</Empty> : (
        <Tbl min={420} head={[{ label: "Date" }, { label: "Type" }, { label: "Godown" }, { label: `Change${row.unit ? ` (${row.unit})` : ""}`, right: true }, { label: "Balance", right: true }]}>
          {moves.map((m) => <tr key={m.id}><td>{dmy(new Date(m.createdAt).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }))}</td><td style={{ textTransform: "capitalize" }}>{m.kind.replace("_", " ")}{m.docNo && m.docId2 ? <span className="sub"> · <Link href={`/app/${m.docKind === "bill" ? "vendor-bills" : m.docKind === "credit_note" ? "credit-notes" : m.docKind === "debit_note" ? "debit-notes" : "invoices"}/${m.docId2}`}>{m.docNo}</Link></span> : null}{m.note && m.kind !== "sale" ? <span className="sub"> · {m.note}</span> : null}</td><td>{names.get(m.godownId) ?? ""}</td><td className="r">{m.qty > 0 ? "+" : ""}{qty(m.qty)}</td><td className="r">{m.balance === undefined ? "" : qty(m.balance)}</td></tr>)}
        </Tbl>
      )}
    </Modal>
  );
}

export function StockView({ adjust: openAdjust }: { adjust?: boolean }) {
  const s = useSession();
  const [godowns, setGodowns] = useState<MasterItem[]>([]), [cats, setCats] = useState<MasterItem[]>([]);
  const [godown, setGodown] = useState(""), [q, setQ] = useState(""), [cat, setCat] = useState(""), [below, setBelow] = useState(false), [slow, setSlow] = useState(false);
  useEffect(() => { const q = new URLSearchParams(window.location.search); if (q.get("slow") === "1") setSlow(true); if (q.get("low") === "1") setBelow(true); if (q.get("q")) setQ(q.get("q")!); }, []);
  const dq = useDebounced(q, 300);
  const [data, setData] = useState<StockOverview | null>(null), [rows, setRows] = useState<StockOverviewRow[]>([]);
  const [error, setError] = useState<string>();
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [adj, setAdj] = useState<{ variant?: Hit } | null>(openAdjust ? {} : null);
  const [alertRow, setAlertRow] = useState<StockOverviewRow | null>(null), [hist, setHist] = useState<StockOverviewRow | null>(null);
  const ac = useRef<AbortController | null>(null);
  useEffect(() => { settings.masters(s.team.id, "godowns").then(setGodowns, () => undefined); settings.masters(s.team.id, "categories").then(setCats, () => undefined); }, [s.team.id]);
  const run = useCallback(async (offset = 0) => {
    ac.current?.abort();
    const c = (ac.current = new AbortController());
    try {
      const r = await stock.overview(s.team.id, { godownId: godown, q: dq, categoryId: cat, below, slow, offset }, c.signal);
      setData(r); setRows((cur) => (offset ? [...cur, ...r.items] : r.items)); setError(undefined);
    } catch (e) { if (!c.signal.aborted) setError(e instanceof ApiError ? e.message : "Could not load stock."); }
  }, [s.team.id, godown, dq, cat, below, slow]);
  useEffect(() => { setSel(new Set()); void run(); return () => ac.current?.abort(); }, [run]);
  const names = new Map(godowns.map((g) => [g.id, g.name]));
  const k = data?.kpis;
  const open = useRowOpen();
  const pg = usePager(rows, data?.nextOffset != null, () => (data?.nextOffset != null ? run(data.nextOffset) : undefined));
  const create = s.can("stock", "create");
  const u = unitOf(rows), un = u ? ` (${u})` : "";
  const [fopen, setFopen] = useState(false);
  const exportCsv = () => {
    const pick = sel.size ? rows.filter((r) => sel.has(r.variantId)) : rows;
    downloadCsv("stock.csv", [["Product", "Color", "Size", `On hand${un}`, `Promised${un}`, `Free${un}`, "Alert below", "Status"], ...pick.map((r) => [r.name, r.colour ?? "", r.size, r.onHand, r.promised, r.free, r.alertBelow, r.low ? "Low" : "Fine"])]);
  };
  return (
    <div className="stk-page">
      <PageHead title="Stock" sub="What you have, where it is, and what is promised">
        <Link href="/app/stock-count" className="btn secondary stk-sec"><Ico n="scan" size={18} />Stock count</Link>
        {create && <Btn kind="secondary" icon="edit" onClick={() => setAdj({})}>Adjust stock</Btn>}
        {create && <Link href="/app/transfers/new" className="btn primary stk-sec"><Ico n="plus" size={18} />New transfer</Link>}
      </PageHead>
      <div className="stk-mob"><Link href="/app/stock-count" className="btn secondary"><Ico n="scan" size={18} />Stock count</Link>{create && <Link href="/app/transfers/new" className="btn secondary"><Ico n="plus" size={18} />New transfer</Link>}</div>
      <div className="kpis stk-kpis" role="group" aria-label="Stock summary" tabIndex={0}>
        <Kpi tone="purple" label="Stock value" value={k ? rs(k.stockValue) : "…"} note="at purchase cost" />
        <Kpi tone="green" label="Total on hand" value={k ? ((k.totals ?? []).map((t) => `${qty(t.qty)}${t.unit ? ` ${t.unit}` : ""}`).join(" + ") || "0") : "…"} note={k ? `${k.designs} designs${(k.inTransit ?? []).length ? ` · ${(k.inTransit ?? []).map((t) => `${qty(t.qty)}${t.unit ? ` ${t.unit}` : ""}`).join(" + ")} on the way` : ""}` : ""} />
        <Kpi tone="red" label="Below alert" value={k ? `${k.belowAlert} designs` : "…"} note={k && k.belowAlert > 0 ? <span className="flex" style={{ gap: 10 }}><button type="button" className="lnk" onClick={() => { setBelow(true); setSlow(false); }}>Show these</button>{s.can("purchase", "create") && <Link href="/app/purchase-orders/new" className="lnk">Order more</Link>}</span> : "All above their alert level"} />
        <Kpi tone="orange" label="Slow moving" value={k ? `${k.slowMoving} designs` : "…"} note="No sale in 90 days" />
      </div>
      <TabsBar items={[{ id: "", label: "All godowns" }, ...godowns.map((g) => ({ id: g.id, label: g.name }))]} value={godown} onChange={setGodown} />
      <div className="po-tools">
        <div className="grp">
          <SearchBox value={q} onChange={setQ} placeholder="Search product or color" />
          <button type="button" className="tbtn fil-btn" aria-expanded={fopen} onClick={() => setFopen((o) => !o)}>Filters{cat || below || slow ? " •" : ""}{fopen ? " ▴" : " ▾"}</button>
          <div className={`fil${fopen ? " open" : ""}`}>
            <Drop label="All categories" value={cat} options={[{ id: "", label: "All categories" }, ...cats.map((c) => ({ id: c.id, label: c.name }))]} onChange={setCat} active={!!cat} />
            <Drop label="Show" value={below ? "below" : slow ? "slow" : ""} options={[{ id: "", label: "All stock" }, { id: "below", label: "Below alert only" }, { id: "slow", label: "Slow moving only" }]} onChange={(v) => { setBelow(v === "below"); setSlow(v === "slow"); }} active={below || slow} />
          </div>
        </div>
        <div className="grp"><Btn kind="secondary" icon="download" className="stk-sec" onClick={exportCsv}>Export</Btn></div>
      </div>
      {error && <p className="err" role="alert">{error}</p>}
      <Tbl cards compact={{ t: "Product", a: "On hand.*", s: "Color", p: "Status", v: "Alert below" }} min={800} head={[{ label: <input type="checkbox" className="chk2" aria-label="Select all" checked={rows.length > 0 && sel.size === rows.length} onChange={(e) => (e.target.checked ? pg.selectAll((all) => setSel(new Set(all.map((r) => r.variantId)))) : setSel(new Set()))} />, w: 44 }, { label: "Product" }, { label: "Color" }, { label: "Size" }, { label: `On hand${un}`, right: true }, { label: `Promised (rolls and open orders)${un}`, right: true }, { label: `Free${un}`, right: true }, { label: "Alert below", right: true }, { label: "Status" }, { label: "", w: 56 }]}>
        {!data ? <SkelRows cols={10} /> : rows.length === 0 ? <tr><td colSpan={10}><Empty>{dq || cat || below || slow ? "Nothing matches." : "No stock yet. Use Adjust stock to add your opening stock."}</Empty></td></tr> : pg.view.map((r) => (
          <tr key={r.variantId} {...open(`/app/products/${r.productId}`)}>
            <td className="ck"><input type="checkbox" className="chk2" aria-label={`Select ${r.name} ${r.colour ?? ""}`} checked={sel.has(r.variantId)} onChange={(e) => setSel((o) => { const n = new Set(o); if (e.target.checked) n.add(r.variantId); else n.delete(r.variantId); return n; })} /></td>
            <td className="b"><Link href={`/app/products/${r.productId}`}>{r.name}</Link></td>
            <td><span className="cellsw">{r.colourHex && <Swatch hex={r.colourHex} size={14} />}{r.colour}<span className="sz-inline">{r.colour ? " · " : ""}{r.size}</span></span></td>
            <td>{r.size}</td><td className="r">{qty(r.onHand)}<span className="sz-inline"> {r.unit}</span></td><td className="r">{qty(r.promised)}</td><td className="r">{qty(r.free)}</td><td className="r"><span className="desk-only">{r.alertBelow ? qty(r.alertBelow) : ""}</span><span className="sz-inline">{(r.byGodown ?? []).length > 1 ? r.byGodown!.map((x) => `${x.godown} ${qty(x.qty)}`).join(" · ") : ""}</span></td>
            <td><Chip tone={r.low ? "red" : "green"}>{r.low ? "Low" : "Fine"}</Chip></td>
            <td className="act"><RowMenu items={[
              ...(create ? [{ label: "Adjust stock", onClick: () => setAdj({ variant: { variantId: r.variantId, sku: "", label: `${r.name}${r.colour ? `, ${r.colour}` : ""} ${r.size}`, qty: r.onHand, unit: r.unit } }) }] : []),
              ...(s.can("stock", "edit") ? [{ label: "Set alert level", onClick: () => setAlertRow(r) }] : []),
              ...(r.low && s.can("purchase", "create") ? [{ label: "Order more", href: "/app/purchase-orders/new" }] : []),
              { label: "Stock history", onClick: () => setHist(r) }]} /></td>
          </tr>
        ))}
      </Tbl>
      {pg.node}
      {adj && godowns.length > 0 && <AdjustModal godowns={godowns} godownId={godown} variant={adj.variant} onClose={() => setAdj(null)} onDone={() => { setAdj(null); void run(); }} />}
      {alertRow && <AlertModal row={alertRow} onClose={() => setAlertRow(null)} onDone={() => { setAlertRow(null); void run(); }} />}
      {hist && <HistoryModal row={hist} names={names} onClose={() => setHist(null)} />}
    </div>
  );
}
