"use client";
import { r2 } from "@dhagabook/shared";
import { Btn, Ico } from "./ds";
import { rs } from "./sales-bits";

export interface PayLine { id: number; mode: string; amount: string; pct: string }
export const newPayLine = (mode = "cash", amount = "", pct = ""): PayLine => ({ id: Date.now() + Math.random(), mode, amount, pct });
export const payTotal = (l: PayLine[]): number => r2(l.reduce((a, x) => a + (Number(x.amount) || 0), 0));
const MODES = [["cash", "Cash"], ["upi", "UPI"], ["bank", "Bank"], ["cheque", "Cheque"], ["card", "Card"]] as const;
const share = (n: number, total: number) => (total > 0 && n > 0 ? String(r2((n / total) * 100)) : "");

/** How one bill is paid: a line per mode, each by amount or by percent of the bill. A new line starts with what is still due. */
export function PayLines({ lines, total, paying, onChange }: { lines: PayLine[]; total: number; paying?: boolean; onChange: (l: PayLine[]) => void }) {
  const sum = payTotal(lines), left = r2(total - sum), word = paying ? "Paid" : "Received";
  const set = (id: number, p: Partial<PayLine>) => onChange(lines.map((x) => (x.id === id ? { ...x, ...p } : x)));
  /** Percent of the bill; when the lines then come to the whole bill, the paise lost to rounding go on this line. */
  const part = (id: number, p: number) => { const n = r2((total * p) / 100), rest = r2(total - payTotal(lines.filter((x) => x.id !== id))); return Math.abs(rest - n) <= 0.05 ? rest : n; };
  const add = () => { const next = MODES.find(([m]) => !lines.some((x) => x.mode === m))?.[0] ?? "cash"; onChange([...lines, newPayLine(next, left > 0 ? String(left) : "", left > 0 ? share(left, total) : "")]); };
  return (
    <div className="payl" role="group" aria-label={`${word} now`}>
      <strong>{word} now</strong>
      {lines.map((x, i) => (
        <div className="payl-r" key={x.id}>
          <select value={x.mode} aria-label={`Mode of payment ${i + 1}`} onChange={(e) => set(x.id, { mode: e.target.value })}>{MODES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          <label className="payl-p"><input type="number" inputMode="decimal" min={0} max={100} step="any" placeholder="0" aria-label={`Percent of payment ${i + 1}`} value={x.pct} onChange={(e) => { const p = Math.min(100, Math.max(0, Number(e.target.value) || 0)); set(x.id, { pct: e.target.value === "" ? "" : String(p), amount: p > 0 ? String(part(x.id, p)) : "" }); }} /><span>%</span></label>
          <input type="number" inputMode="decimal" min={0} step="any" placeholder="₹0" aria-label={`Amount of payment ${i + 1}`} value={x.amount} onChange={(e) => set(x.id, { amount: e.target.value, pct: share(Number(e.target.value) || 0, total) })} />
          {lines.length > 1 && <button type="button" className="iconbtn" aria-label={`Remove payment ${i + 1}`} onClick={() => onChange(lines.filter((y) => y.id !== x.id))}><Ico n="close" /></button>}
        </div>))}
      <div className="payl-f">
        {lines.length < MODES.length && <Btn kind="soft" icon="plus" onClick={add}>Add another payment</Btn>}
        {left < 0 ? <span className="err" role="alert">{rs(-left)} more than the bill</span> : sum > 0 && <span className="muted">{left > 0 ? `${rs(left)} still due` : "Paid in full"}</span>}
      </div>
    </div>
  );
}
