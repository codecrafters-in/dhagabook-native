"use client";
import { useEffect, useState } from "react";
import type { CommissionScope } from "@dhagabook/shared";
import { Btn, Chip, Empty, Input, Seg, Tbl } from "../../../components/ds";
import { useDebounced } from "../../../components/use-debounced";
import { catalog, parties } from "../../../lib/api";
import { useSession } from "../../session";

export const SCOPE: Record<CommissionScope, string> = { customer: "Customer", category: "Category", product: "Product" };
/** A rule being built on the form; `id` is set once it exists on the server. */
export type DraftRule = { id?: string; scope: CommissionScope; targetId: string; targetName: string; rate: number };
type Opt = { id: string; name: string; sub: string };

/** Pick who the rule is for (customer, category or product), type a rate, add it to the list. Nothing is saved until the form is. */
export function RuleBuilder({ rules, onChange, disabled }: { rules: DraftRule[]; onChange: (r: DraftRule[]) => void; disabled?: boolean }) {
  const s = useSession(), tid = s.team.id;
  const [scope, setScope] = useState<CommissionScope>("customer"), [find, setFind] = useState(""), [rate, setRate] = useState("");
  const [target, setTarget] = useState<Opt | null>(null), [opts, setOpts] = useState<Opt[] | null>(null), [cats, setCats] = useState<Opt[]>([]);
  const dq = useDebounced(find, 250);
  useEffect(() => { void catalog.categories(tid).then((l) => setCats(l.filter((c) => !c.archived).map((c) => ({ id: c.id, name: c.name, sub: "" })))).catch(() => undefined); }, [tid]);
  useEffect(() => { setTarget(null); setFind(""); setOpts(null); }, [scope]);
  useEffect(() => {
    let on = true;
    const set = (l: Opt[]) => { if (on) setOpts(l); };
    if (scope === "customer") void parties.list(tid, { q: dq.trim(), kind: "customer" }).then((p) => set(p.items.slice(0, 30).map((x) => ({ id: x.id, name: x.name, sub: [x.city, x.phone].filter(Boolean).join(" · ") })))).catch(() => set([]));
    else if (scope === "product") void catalog.list(tid, { q: dq.trim(), limit: "30" }).then((p) => set(p.items.map((x) => ({ id: x.id, name: x.name, sub: x.designNo })))).catch(() => set([]));
    return () => { on = false; };
  }, [scope, dq, tid]);
  const shown = scope === "category" ? cats.filter((c) => c.name.toLowerCase().includes(find.trim().toLowerCase())) : opts;
  const noun = SCOPE[scope].toLowerCase();
  const ready = !!target && rate !== "" && Number(rate) >= 0 && Number(rate) <= 100;
  const add = () => {
    if (!target) return;
    const rest = rules.filter((r) => !(r.scope === scope && r.targetId === target.id));
    const old = rules.find((r) => r.scope === scope && r.targetId === target.id);
    onChange([...rest, { id: old?.id, scope, targetId: target.id, targetName: target.name, rate: Number(rate) }]);
    setRate(""); setTarget(null);
  };
  return (
    <>
      {!disabled && (
        <div className="ag-form" onKeyDown={(e) => { if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") { e.preventDefault(); if (ready) add(); } }}>
          <div className="ag-step"><span className="ag-n">1</span><b>Applies to</b>
            <Seg label="Applies to" value={scope} onChange={(v) => setScope(v as CommissionScope)} items={(Object.keys(SCOPE) as CommissionScope[]).map((k) => ({ id: k, label: SCOPE[k] }))} /></div>
          <div className="ag-step"><span className="ag-n">2</span><b>Pick the {noun}</b></div>
          {target ? (
            <div className="ag-picked"><span><b>{target.name}</b>{target.sub && <small>{target.sub}</small>}</span><button type="button" className="btn ghost" onClick={() => setTarget(null)}>Change</button></div>
          ) : (
            <div className="ag-pick">
              <Input label={`Search ${noun}`} value={find} placeholder={scope === "product" ? "Design number or name" : scope === "customer" ? "Name or phone" : "Category name"} onChange={(e) => setFind(e.target.value)} />
              <ul className="ag-list" aria-label={`${SCOPE[scope]} list`}>
                {shown === null ? <li className="ag-empty">Loading…</li> : shown.length === 0 ? <li className="ag-empty">No {noun} found.</li> : shown.map((o) => (
                  <li key={o.id}><button type="button" onClick={() => setTarget(o)}><span>{o.name}</span>{o.sub && <small>{o.sub}</small>}</button></li>))}
              </ul>
            </div>
          )}
          <div className="ag-step"><span className="ag-n">3</span><b>Commission</b></div>
          <div className="ag-rate">
            <Input label="Commission %" type="number" min={0} max={100} step="0.01" value={rate} onChange={(e) => setRate(e.target.value)} hint={target ? `For ${target.name}` : `Pick a ${noun} first`} />
            <Btn disabled={!ready} onClick={add}>Add rule</Btn>
          </div>
        </div>
      )}
      <RuleTable rules={rules} onRemove={disabled ? undefined : (r) => onChange(rules.filter((x) => x !== r))} />
    </>
  );
}

export function RuleTable({ rules, onRemove }: { rules: DraftRule[]; onRemove?: (r: DraftRule) => void }) {
  if (rules.length === 0) return <Empty>No rules yet. Every sale earns the default rate.</Empty>;
  return (
    <Tbl min={480} head={[{ label: "Applies to" }, { label: "Name" }, { label: "Commission", right: true }, ...(onRemove ? [{ label: "", w: 90 }] : [])]}>
      {rules.map((r) => (
        <tr key={`${r.scope}${r.targetId}`}><td><Chip tone="blue">{SCOPE[r.scope]}</Chip></td><td className="b">{r.targetName}</td><td className="r">{r.rate}%</td>
          {onRemove && <td className="r"><Btn kind="secondary" aria-label={`Remove rule for ${r.targetName}`} onClick={() => onRemove(r)}>Remove</Btn></td>}</tr>
      ))}
    </Tbl>
  );
}
