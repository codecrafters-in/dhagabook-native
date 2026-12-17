"use client";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { MasterItem, MasterKind, PrefSection, Prefs } from "@dhagabook/shared";
import { ApiError, settings } from "../../lib/api";
import { Btn, Ico, Input } from "../../components/ds";
import { useSession } from "../session";
import { sx } from "./api";

export const errText = (e: unknown) => (e instanceof ApiError ? e.message : "Could not reach the server. Check your connection.");

export function Toggle({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} className="set-tog" onClick={() => onChange(!on)} />;
}

/** One line of a settings card: title, helper text, and a switch (or any control) on the right. */
export function ToggleRow({ title, sub, on, onChange, disabled, children }: { title: string; sub?: string; on?: boolean; onChange?: (v: boolean) => void; disabled?: boolean; children?: ReactNode }) {
  return (
    <div className="set-row">
      <div><b>{title}</b>{sub && <small>{sub}</small>}</div>
      {children ?? <Toggle on={!!on} onChange={onChange!} label={title} disabled={disabled} />}
    </div>
  );
}

export function Modal({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  // Runs once: the caller's onClose changes on every keystroke, and re-running this would pull focus back to the first field.
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>("input,select,textarea")?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") close.current(); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, []);
  return (
    <div className="set-bg" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="set-mdl" role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <div className="set-mh"><h2>{title}</h2><button type="button" className="tbtn icon" aria-label="Close" onClick={onClose}><Ico n="close" /></button></div>
        {children}
        <div className="set-mf">{footer}</div>
      </div>
    </div>
  );
}

/** Loads one preference block, keeps a draft, and saves it. `canEdit` follows the settings permission. */
export function usePref<K extends PrefSection>(section: K) {
  const s = useSession();
  const [v, setV] = useState<Prefs[K] | null>(null);
  const [state, setState] = useState<{ busy: boolean; saved: boolean; error?: string }>({ busy: false, saved: false });
  useEffect(() => { void sx.pref(s.team.id, section).then(setV); }, [s.team.id, section]);
  const patch = (p: Partial<Prefs[K]>) => { setState((x) => ({ ...x, saved: false })); setV((x) => (x ? { ...x, ...p } : x)); };
  const save = async (next?: Prefs[K]) => {
    setState({ busy: true, saved: false });
    try { setV(await sx.savePref(s.team.id, section, next ?? v!)); setState({ busy: false, saved: true }); }
    catch (e) { setState({ busy: false, saved: false, error: errText(e) }); }
  };
  return { v, patch, save, ...state, canEdit: s.can("settings", "edit"), tid: s.team.id };
}

/** A master list with add / update / remove and optional usage numbers. */
export function useMasters(kind: MasterKind, withUsage = false) {
  const s = useSession();
  const [items, setItems] = useState<MasterItem[] | null>(null);
  const [usage, setUsage] = useState<Record<string, number>>({});
  const [error, setError] = useState<string>();
  const load = useCallback(async () => {
    try {
      const [all, u] = await Promise.all([settings.masters(s.team.id, kind, false), withUsage ? sx.usage(s.team.id, kind) : Promise.resolve({})]);
      setItems(all); setUsage(u);
    } catch (e) { setError(errText(e)); setItems([]); }
  }, [s.team.id, kind, withUsage]);
  useEffect(() => { void load(); }, [load]);
  const run = async (fn: () => Promise<unknown>): Promise<boolean> => {
    setError(undefined);
    try { await fn(); await load(); return true; } catch (e) { setError(errText(e)); return false; }
  };
  return {
    items, usage, error, setError, load,
    add: (body: Record<string, unknown>) => run(() => settings.addMaster(s.team.id, kind, body)),
    update: (id: string, body: Record<string, unknown>) => run(() => settings.updateMaster(s.team.id, kind, id, body)),
    remove: async (id: string) => { const n = (items ?? []).find((x) => x.id === id)?.name ?? "this row"; if (!window.confirm(`Delete "${n}"? This cannot be undone. A row that is already used cannot be deleted.`)) return false; return run(() => settings.deleteMaster(s.team.id, kind, id)); },
    canCreate: s.can("masters", "create"), canEdit: s.can("masters", "edit"), canDelete: s.can("masters", "delete"),
  };
}

export function SaveBar({ busy, saved, error, onSave, onCancel, disabled, label = "Save changes" }: { busy: boolean; saved: boolean; error?: string; onSave: () => void; onCancel?: () => void; disabled?: boolean; label?: string }) {
  return (
    <div className="set-foot">
      {error && <p className="set-err" role="alert">{error}</p>}
      {saved && <span className="set-ok" role="status">Saved</span>}
      {onCancel && <Btn kind="secondary" onClick={onCancel}>Cancel</Btn>}
      <Btn busy={busy} disabled={disabled} onClick={onSave}>{label}</Btn>
    </div>
  );
}

export const NotConnected = ({ children }: { children?: ReactNode }) => <p className="set-note" role="note">{children ?? "Not connected. You can save these details now; they start working once the connection is set up by the Dhagabook team."}</p>;

/** Fixes a typo in a list row without deleting and re-adding it. */
export function RenameBtn({ name, onSave }: { name: string; onSave: (name: string) => Promise<boolean> }) {
  const [open, setOpen] = useState(false), [v, setV] = useState(name), [busy, setBusy] = useState(false);
  return (
    <>
      <Btn kind="secondary" className="sm" aria-label={`Rename ${name}`} onClick={() => { setV(name); setOpen(true); }}>Edit</Btn>{" "}
      {open && <Modal title={`Edit ${name}`} onClose={() => setOpen(false)} footer={<><Btn kind="secondary" onClick={() => setOpen(false)}>Cancel</Btn><Btn busy={busy} disabled={!v.trim()} onClick={() => { setBusy(true); void onSave(v.trim()).then((ok) => { setBusy(false); if (ok) setOpen(false); }); }}>Save</Btn></>}>
        <Input label="Name" value={v} maxLength={60} onChange={(e) => setV(e.target.value)} />
      </Modal>}
    </>
  );
}
