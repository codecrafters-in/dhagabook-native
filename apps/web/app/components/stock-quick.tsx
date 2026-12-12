"use client";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { roundQty, type MasterItem } from "@dhagabook/shared";
import { ApiError, settings, stock } from "../lib/api";
import { Btn, Ico, Input, Sel } from "./ds";
import { useSession } from "../app/session";

/** Add or take off stock for one size and colour, right where you are. */
function StockQuick({ variantId, label, current, onClose, onDone }: { variantId: string; label: string; current: number; onClose: () => void; onDone: (delta: number) => void }) {
  const s = useSession();
  const [godowns, setGodowns] = useState<MasterItem[] | null>(null), [g, setG] = useState(""), [newG, setNewG] = useState("Main godown");
  const [qty, setQty] = useState(""), [dir, setDir] = useState<"add" | "less">("add");
  const [error, setError] = useState<string>(), [busy, setBusy] = useState(false);
  useEffect(() => { void settings.masters(s.team.id, "godowns").then((l) => { setGodowns(l); setG(l[0]?.id ?? ""); }, () => setGodowns([])); }, [s.team.id]);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const n = roundQty(Number(qty));
    if (!(n > 0)) return setError("Enter how many to " + (dir === "add" ? "add." : "take off."));
    setBusy(true); setError(undefined);
    try {
      let gid = g;
      if (!gid) gid = (await settings.addMaster(s.team.id, "godowns", { name: newG.trim() || "Main godown" })).id;
      const delta = dir === "add" ? n : -n;
      await stock.post(s.team.id, "adjust", { godownId: gid, note: dir === "add" ? "Stock added by hand" : "Stock taken off by hand", reason: dir === "add" ? "Opening stock" : "Counting correction", lines: [{ variantId, qty: delta }] });
      onDone(delta); onClose();
    } catch (x) { setError(x instanceof ApiError ? x.message : "Could not update the stock."); setBusy(false); }
  };
  return createPortal(
    <div className="mdl-bg ib-pop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <form className="mdl" role="dialog" aria-modal="true" aria-label={`Update stock, ${label}`} style={{ width: 420 }} onSubmit={(e) => void submit(e)}>
        <div className="mdl-h"><h2>Update stock</h2><button type="button" className="iconbtn" aria-label="Close stock" onClick={onClose}><Ico n="close" /></button></div>
        <div className="mdl-b">
          <p style={{ margin: 0 }} className="muted">{label} · {current.toLocaleString("en-IN")} in stock now</p>
          <div className="pills" role="group" aria-label="Change">
            <button type="button" aria-pressed={dir === "add"} onClick={() => setDir("add")}>Add stock</button>
            <button type="button" aria-pressed={dir === "less"} onClick={() => setDir("less")}>Take off stock</button>
          </div>
          <div className="fgrid">
            <Input label={dir === "add" ? "How many to add" : "How many to take off"} type="number" min={0} step="any" inputMode="decimal" autoFocus value={qty} onChange={(e) => setQty(e.target.value)} />
            {godowns && godowns.length > 1 && <Sel label="Godown" value={g} onChange={(e) => setG(e.target.value)}>{godowns.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Sel>}
            {godowns && godowns.length === 0 && <Input label="Godown (first time)" value={newG} maxLength={60} onChange={(e) => setNewG(e.target.value)} />}
          </div>
          {error && <p className="err" role="alert">{error}</p>}
        </div>
        <div className="mdl-f"><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn type="submit" busy={busy}>Save stock</Btn></div>
      </form>
    </div>, document.body);
}

/** The stock number as a button: press it to change the stock without leaving the page. */
export function StockPill({ variantId, label, stock: n, unit = "", onChange, bare, text: txt }: { text?: string; variantId: string; label: string; stock: number; unit?: string; onChange: (newStock: number) => void; bare?: boolean }) {
  const s = useSession();
  const [open, setOpen] = useState(false);
  const last = useRef(n);
  last.current = n;
  const text = txt ?? `${n.toLocaleString("en-IN")}${unit}`;
  if (!s.can("stock", "create")) return <span className={bare ? undefined : `pill ${n > 0 ? "green" : "red"}`}>{text}</span>;
  return (
    <>
      <button type="button" className={bare ? "ib-stk bare" : `pill ${n > 0 ? "green" : "red"} ib-stk`} aria-label={`${text}${n > 0 ? "" : " Add stock"}, update stock for ${label}`} title="Change the stock" onClick={() => setOpen(true)}>{text}{n > 0 ? "" : " · Add stock"}</button>
      {open && <StockQuick variantId={variantId} label={label} current={n} onClose={() => setOpen(false)} onDone={(d) => onChange(last.current + d)} />}
    </>
  );
}
