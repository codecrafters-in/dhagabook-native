"use client";
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ApiError } from "../../lib/api";
import { downloadCsv } from "../../lib/csv";
import { todayIso } from "../../lib/dates";
import { Btn, Ico, Input, Sel, menuPlace, registerPageExport, usePop } from "../../components/ds";

export const rs = (n: number) => `${n < 0 ? "-" : ""}₹${Math.abs(n).toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const FULL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** Day and month; the year is added when it is not this year, so an old date is never mistaken for a coming one. */
export const dm = (iso: string | null | undefined) => (iso ? `${iso.slice(8, 10)} ${MON[+iso.slice(5, 7) - 1]}${iso.slice(0, 4) !== todayIso().slice(0, 4) ? ` ${iso.slice(0, 4)}` : ""}` : "");
export const dmy = (iso: string) => `${iso.slice(8, 10)} ${MON[+iso.slice(5, 7) - 1]} ${iso.slice(0, 4)}`;
export const monthName = (m: string) => `${FULL[+m.slice(5, 7) - 1]} ${m.slice(0, 4)}`;
export const monthOpts = (n = 12) => { const d = new Date(); return Array.from({ length: n }, (_, i) => { const x = new Date(Date.UTC(d.getFullYear(), d.getMonth() - i, 1)); const v = x.toISOString().slice(0, 7); return { v, label: monthName(v) }; }); };
export const thisMonth = () => todayIso().slice(0, 7);
export { todayIso } from "../../lib/dates";
export const errMsg = (e: unknown) => (e instanceof ApiError ? e.message : "Something went wrong.");

/** Loads data for a screen; `reload` refetches. Errors show as text, never as fake data. */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T>(); const [error, setError] = useState<string>(); const [busy, setBusy] = useState(true);
  const f = useRef(fn); f.current = fn;
  const reload = useCallback(() => { setBusy(true); return f.current().then((d) => { setData(d); setError(undefined); }).catch((e) => setError(errMsg(e))).finally(() => setBusy(false)); }, deps);
  useEffect(() => { void reload(); }, [reload]);
  return { data, error, busy, reload };
}

/** Filter dropdown that looks like the design's filter buttons ("This month ▾"). */
export function FSel({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: { v: string; label: string }[] }) {
  return <span className="xt-fsel"><select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>{options.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}</select><Ico n="chevron" size={16} /></span>;
}

/** A filter bar. On a phone only the search box shows; everything else sits behind one "Filters" button that counts the filters that are on. */
export function XtBar({ active = 0, children }: { active?: number; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`xt-bar${open ? " fopen" : ""}`}>
      <button type="button" className="tbtn fil-btn" aria-expanded={open} onClick={() => setOpen((o) => !o)}>Filters{active ? <span className="fcount">{active}</span> : null}{open ? " ▴" : " ▾"}</button>
      {children}
    </div>
  );
}

/** Export and print buttons on the right of a filter bar. */
export function ExportPrint({ onExport, local }: { onExport?: () => void; local?: boolean }) {
  // On phones the page's More menu carries these two actions; the buttons here are for desktop.
  const ref = useRef<{ fn?: () => void }>({});
  ref.current.fn = onExport;
  useEffect(() => { if (local) return; registerPageExport(ref.current); return () => registerPageExport(null); }, [local]);
  return <div className={local ? "rt" : "rt ep"}><Btn kind="secondary" icon="download" onClick={onExport} disabled={!onExport}>Export</Btn><button type="button" className="iconbtn" aria-label="Print" style={{ border: "1px solid var(--ctl)", background: "#fff" }} onClick={() => window.print()}><Ico n="print" size={18} /></button></div>;
}
export const exportRows = (name: string, head: string[], rows: (string | number)[][]) => downloadCsv(name, [head, ...rows]);

export function RowMenu({ items }: { items: { label: string; onClick: () => void; danger?: boolean }[] }) {
  const p = usePop();
  const [at, setAt] = useState<CSSProperties>();
  if (!items.length) return null;
  return (
    <div className="rel" ref={p.ref} style={{ display: "inline-block" }}>
      <button type="button" className="iconbtn" aria-label="Row actions" aria-expanded={p.open} onClick={(e) => { setAt(menuPlace(e.currentTarget, items.length)); p.setOpen(!p.open); }}><Ico n="more" size={18} /></button>
      {p.open && <div className="pop r" role="menu" style={{ minWidth: 190, ...at }}>{items.map((i) => <button key={i.label} type="button" role="menuitem" className="pi" style={i.danger ? { color: "var(--red)" } : undefined} onClick={() => { p.setOpen(false); i.onClick(); }}>{i.label}</button>)}</div>}
    </div>
  );
}

/** A designed "are you sure" box for deleting one thing (never the browser popup). */
export function ConfirmDelete({ title, text, onClose, onConfirm }: { title: string; text: string; onClose: () => void; onConfirm: () => Promise<void> }) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState<string>();
  const go = async () => { setBusy(true); setErr(undefined); try { await onConfirm(); } catch (e) { setErr(errMsg(e)); setBusy(false); } };
  return (
    <Modal title={title} onClose={onClose} footer={<><Btn kind="secondary" onClick={onClose}>Keep it</Btn><Btn kind="danger" busy={busy} onClick={() => void go()}>Delete</Btn></>}>
      <p style={{ margin: 0 }}>{text}</p>
      <Err>{err}</Err>
    </Modal>
  );
}

export function Modal({ title, onClose, children, footer, wide }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    // On a phone the first field would open the keyboard over the form, so focus only where there is room for a keyboard beside it.
    if (window.matchMedia?.("(min-width: 701px)").matches) ref.current?.querySelector<HTMLElement>("input,select,textarea,button:not([aria-label=Close])")?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("keydown", esc); prev?.focus(); };
  }, [onClose]);
  return (
    <div className="xt-modal-bg" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`xt-modal${wide ? " wide" : ""}`} role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <header><h2>{title}</h2><button type="button" className="iconbtn" aria-label="Close" onClick={onClose}><Ico n="close" size={20} /></button></header>
        <div className="bd" tabIndex={0}>{children}</div>
        {footer && <footer>{footer}</footer>}
      </div>
    </div>
  );
}

/** Row selection for tables with a checkbox column. */
export function useSelection() {
  const [sel, setSel] = useState<Set<string>>(new Set());
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const all = (ids: string[]) => setSel((s) => (ids.length > 0 && ids.every((i) => s.has(i)) ? new Set() : new Set(ids)));
  return { sel, toggle, all, clear: () => setSel(new Set()) };
}
export const CheckAll = ({ ids, sel, all }: { ids: string[]; sel: Set<string>; all: (ids: string[]) => void }) => <input type="checkbox" className="xt-cb" aria-label="Select all" checked={ids.length > 0 && ids.every((i) => sel.has(i))} onChange={() => all(ids)} />;
export const CheckRow = ({ id, sel, toggle }: { id: string; sel: Set<string>; toggle: (id: string) => void }) => <input type="checkbox" className="xt-cb" aria-label="Select row" checked={sel.has(id)} onChange={() => toggle(id)} />;
export const Err = ({ children }: { children?: string }) => (children ? <p className="err" role="alert">{children}</p> : null);

export function downloadJson(name: string, data: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const a = document.createElement("a"); a.href = url; a.download = name; a.click(); URL.revokeObjectURL(url);
}
/** "November 2026" picker used by the GST screens, payroll and attendance. */
export function MonthPick({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return <FSel label="Month" value={value} onChange={onChange} options={monthOpts(24).map((m) => ({ v: m.v, label: m.label }))} />;
}

import type { PartyListItem } from "@dhagabook/shared";
import { parties, settings, stock } from "../../lib/api";
export function usePartyOptions(tid: string, kind: string) {
  const [list, setList] = useState<PartyListItem[]>([]);
  useEffect(() => { void parties.search(tid, "", kind).then(setList).catch(() => undefined); }, [tid, kind]);
  return list;
}

/** 95 -> "1h 35m", 0 -> "0m" */
export const hrs = (min: number) => (min >= 60 ? `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, "0")}m` : `${min}m`);

/** Active godowns for a stock choice. */
export function useGodowns(tid: string) {
  const [list, setList] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => { void settings.masters(tid, "godowns").then((l) => setList(l.filter((g) => !g.archived)), () => undefined); }, [tid]);
  return list;
}

/** Search the catalogue and pick one item (a size and colour of a product). `current` is the label to show for an already chosen id. */
export function VariantPick({ tid, label, value, current, onChange }: { tid: string; label: string; value: string; current?: string; onChange: (id: string, label: string, unit?: string) => void }) {
  const [q, setQ] = useState(""), [hits, setHits] = useState<{ variantId: string; label: string; unit?: string }[]>([]);
  useEffect(() => {
    if (q.trim().length < 2) { setHits([]); return; }
    const ac = new AbortController();
    const t = setTimeout(() => { void stock.variants(tid, q.trim(), undefined, ac.signal).then(setHits, () => undefined); }, 250);
    return () => { clearTimeout(t); ac.abort(); };
  }, [q, tid]);
  return (
    <div className="stack" style={{ gap: 6 }}>
      <Input label={`${label} (search)`} value={q} placeholder={value ? `Now: ${current ?? "chosen"}` : "Type a design or size"} onChange={(e) => setQ(e.target.value)} />
      <Sel label={label} value={value} onChange={(e) => onChange(e.target.value, hits.find((h) => h.variantId === e.target.value)?.label ?? "", hits.find((h) => h.variantId === e.target.value)?.unit)}>
        <option value="">None (not linked to stock)</option>
        {value && !hits.some((h) => h.variantId === value) && <option value={value}>{current || "Chosen item"}</option>}
        {hits.map((h) => <option key={h.variantId} value={h.variantId}>{h.label}</option>)}
      </Sel>
    </div>
  );
}

/** A click anywhere on a row (but not on its checkbox, buttons or menu) opens it. */
export const openOnClick = (open: (() => void) | null) => (e: React.MouseEvent) => {
  if (!open || (e.target as HTMLElement).closest("a,button,input,select,textarea,label,[role=menu],[role=menuitem]")) return;
  open();
};
/** The row's name as a real button, so a keyboard can open it too. */
export const OpenName = ({ open, children }: { open: (() => void) | null; children: React.ReactNode }) => (open ? <button type="button" className="lnk" onClick={open}>{children}</button> : <>{children}</>);
/** A hint that fills something in for you: "Suggested: X". */
export function Suggest({ label, options }: { label: string; options: { text: string; onUse: () => void }[] }) {
  if (!options.length) return null;
  return <p className="hint suggest" role="status">{label} {options.map((o) => <button type="button" key={o.text} className="lnk" onClick={o.onUse}>{o.text}</button>)}</p>;
}

/** Ask for a reason, then run the action (cancel or delete). */
export function ReasonDialog({ title, text, action, onClose, onConfirm }: { title: string; text: string; action: string; onClose: () => void; onConfirm: (reason: string) => Promise<void> }) {
  const [reason, setReason] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState<string>();
  const go = async () => { setBusy(true); setErr(undefined); try { await onConfirm(reason.trim()); } catch (e) { setErr(errMsg(e)); setBusy(false); } };
  return (
    <Modal title={title} onClose={onClose} footer={<><Btn kind="secondary" onClick={onClose}>Keep it</Btn><Btn kind="danger" busy={busy} disabled={reason.trim().length < 3} onClick={() => void go()}>{action}</Btn></>}>
      <p style={{ margin: 0 }}>{text}</p>
      <Input label="Reason" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
      <Err>{err}</Err>
    </Modal>
  );
}
