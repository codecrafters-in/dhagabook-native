"use client";
import type { BomRow, ShopPerson, StepFile } from "@dhagabook/shared";
import { useState } from "react";
import { Area, Avatar, Btn, Input, Seg, Sel } from "../../components/ds";
import { PartyPicker } from "../../components/party-picker";
import { production } from "../../lib/ext-api";
import { useSession } from "../session";
import { PeopleDialog } from "../work-centers/people";
import { StepFiles } from "./step-files";
import { Err, VariantPick, errMsg, useLoad } from "./ui";

/** The steps and materials of a bill of materials or of one production order: the same boxes in both places. */
export type Line = { component: string; qty: string; unit: string; rate: string; variantId: string; label: string; step: string };
export type Step = { name: string; workCenterId: string; minutes: string; employeeId: string; instructions: string; files: StepFile[]; /** Done by an outside party (job work). */ outside: boolean; jobPartyId: string; jobParty: string; jobRate: string };
export const blankLine = (): Line => ({ component: "", qty: "", unit: "m", rate: "", variantId: "", label: "", step: "" });
const blankStep = (): Step => ({ name: "", workCenterId: "", minutes: "", employeeId: "", instructions: "", files: [], outside: false, jobPartyId: "", jobParty: "", jobRate: "" });
const round = (n: number) => Math.round(n * 1000) / 1000;
/** `times` turns the amounts of one batch into the amounts of an order. */
export const linesOf = (rows: BomRow["lines"], times = 1): Line[] => rows.map((l) => ({ component: l.component, qty: String(round(l.qty * times)), unit: l.unit, rate: String(l.rate ?? ""), variantId: l.variantId ?? "", label: "", step: l.step ? String(l.step) : "" }));
export const stepsOf = (rows: { name: string; workCenterId?: string | null; minutes: number; assignedId?: string | null; instructions?: string; files?: StepFile[]; outside?: boolean; jobPartyId?: string | null; jobParty?: string; jobRate?: number }[], times = 1): Step[] => rows.map((o) => ({ name: o.name, workCenterId: o.workCenterId ?? "", minutes: o.minutes ? String(round(o.minutes * times)) : "", employeeId: o.assignedId ?? "", instructions: o.instructions ?? "", files: o.files ?? [], outside: !!o.outside, jobPartyId: o.jobPartyId ?? "", jobParty: o.jobParty ?? "", jobRate: o.jobRate ? String(o.jobRate) : "" }));
/** The steps a bill of materials gives an order. A product made wholly outside is one step, done by its usual party. */
export const stepsOfBom = (b: BomRow, times = 1): Step[] => stepsOf(b.makeBy === "jobwork" && !b.operations.length ? [{ name: b.workType || "Job work", minutes: 0, outside: true, jobPartyId: b.jobPartyId, jobParty: b.jobParty }] : b.operations, times);
/** The bill to fill in by itself: the only one made here, or the only one there is. */
export const usualBom = (rows: BomRow[]): BomRow | undefined => { const here = rows.filter((b) => b.makeBy !== "jobwork"); return here.length === 1 ? here[0] : rows.length === 1 ? rows[0] : undefined; };
/** What is sent: empty rows are left out, and a material keeps its step when an empty step before it goes. */
export function recipeBody(lines: Line[], steps: Step[]) {
  const kept = steps.map((x, i) => ({ x, i })).filter(({ x }) => x.name.trim());
  const at = (step: string) => { const k = kept.findIndex(({ i }) => i === Number(step) - 1); return k < 0 ? null : k + 1; };
  return {
    lines: lines.filter((l) => l.component.trim()).map((l) => ({ component: l.component.trim(), qty: Number(l.qty), unit: l.unit, rate: Number(l.rate) || 0, variantId: l.variantId || null, step: at(l.step) })),
    operations: kept.map(({ x }) => ({ name: x.name.trim(), workCenterId: x.workCenterId || null, minutes: Number(x.minutes) || 0, employeeId: x.employeeId || null, instructions: x.instructions.trim(), files: x.files, ...(x.outside ? { workCenterId: null, employeeId: null, minutes: 0, outside: true, jobPartyId: x.jobPartyId || null, jobRate: Number(x.jobRate) || 0 } : {}) })),
  };
}
/** The first thing wrong with the rows, in words, or nothing. */
export const recipeError = (lines: Line[]) => { const bad = lines.find((l) => l.component.trim() && !(Number(l.qty) > 0)); return bad ? `Enter how much ${bad.component.trim()} is needed.` : undefined; };

const NAMES = ["Cutting", "Stitching", "Dyeing", "Printing", "Embroidery", "Washing", "Finishing and packing"];
const box = { border: "1px solid var(--line)", borderRadius: 10, padding: 10, display: "grid", gap: 10 } as const;

const AWAY = { leave: "on leave today", absent: "absent today", left: "gone home", not_in: "not in yet today", here: "", unknown: "" } as const;
/** Who does a step: the people of its section, as set in Work centers. It is given to someone else only when one of them is not here by today's attendance (or no attendance is kept), for this order alone (`onChange`; a bill of materials has none). */
export function StepDoer({ people, center, value, onChange, onPeople }: { people?: ShopPerson[] | null; center: { id: string; name: string } | null; value: string; onChange?: (id: string) => void; onPeople: () => Promise<unknown> | void }) {
  const s = useSession(), [choose, setChoose] = useState(false), [add, setAdd] = useState(false);
  if (!people) return null;
  const own = center ? people.filter((p) => p.workCenterId === center.id) : [], one = value ? people.find((p) => p.id === value) : undefined, who = value ? (one ? [one] : []) : own, allHere = own.length > 0 && own.every((p) => p.today === "here");
  return (
    <div className="sf-doer">
      <span className="sub">Who does it</span>
      {who.length > 0 ? <div>{who.map((p) => <span key={p.id} className="sf-name"><Avatar name={p.name} /><b>{p.name}</b>{!p.hasPin && <span className="sub late">no PIN yet</span>}{AWAY[p.today] && <span className="sub late">{AWAY[p.today]}</span>}</span>)}</div>
        : <span>{value ? "The person chosen no longer works here." : center ? `Nobody works in ${center.name} yet, so anyone with a PIN can do it.` : "Choose a section: its people do the step."}</span>}
      {value ? <span className="sub">Only for this order, in place of the people of the section.</span> : who.length > 0 && <span className="sub">From {center!.name} in Work centers{who.length > 1 ? ". Any of them can do it." : ""}</span>}
      {choose && onChange && <Sel label="Give it to" value={value} onChange={(e) => { onChange(e.target.value); setChoose(false); }}>
        <option value="">{center ? `The people of ${center.name}` : "Anyone"}</option>
        {people.map((p) => <option key={p.id} value={p.id}>{p.name}{p.hasPin ? "" : " (no PIN yet)"}{AWAY[p.today] ? ` (${AWAY[p.today]})` : ""}</option>)}
      </Sel>}
      <div className="sf-links">
        {center && !own.length && !value && s.can("hr", "edit") && <button type="button" className="lnk" onClick={() => setAdd(true)}>Add people to {center.name}</button>}
        {onChange && !choose && !value && !allHere && people.length > 0 && <button type="button" className="lnk" onClick={() => setChoose(true)}>{own.length ? "Someone is away? Give it to another person" : "Give it to one person"}</button>}
        {onChange && value && <button type="button" className="lnk" onClick={() => { onChange(""); setChoose(false); }}>{center ? `Back to the people of ${center.name}` : "Take the name off"}</button>}
      </div>
      {add && center && <PeopleDialog center={center} onClose={() => { setAdd(false); void onPeople(); }} />}
    </div>
  );
}

/** Is a step done by our own people, or sent to a job worker? */
export function StepPlace({ outside, party, rate, onOutside, onParty, onRate }: { outside: boolean; party: string; rate: string; onOutside: (v: boolean) => void; onParty: (p: { id: string; name: string }) => void; onRate: (v: string) => void }) {
  return (
    <>
      <div><Seg label="Who does this step" value={outside ? "out" : "in"} onChange={(v) => onOutside(v === "out")} items={[{ id: "in", label: "In my place" }, { id: "out", label: "Outside (job work)" }]} /></div>
      {outside && <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 8 }}>
        <PartyPicker label="Party (or choose when sending)" kind="vendor" value={party} onPick={(p) => onParty({ id: p.id, name: p.name })} />
        <Input label="Job rate for one (optional)" type="number" min={0} step="0.01" inputMode="decimal" value={rate} onChange={(e) => onRate(e.target.value)} />
      </div>}
    </>
  );
}

/** `give`: a step can be given to one person, on an order only. */
export function StepsEditor({ steps, onSteps, lines, onLines, give }: { give?: boolean; steps: Step[]; onSteps: (s: Step[]) => void; lines: Line[]; onLines: (l: Line[]) => void }) {
  const s = useSession(), centers = useLoad(() => production.workCenters(s.team.id), [s.team.id]);
  const people = useLoad(() => production.shopPeople(s.team.id), [s.team.id]);
  const [err, setErr] = useState<string>(), [busy, setBusy] = useState(false);
  const open = (centers.data ?? []).filter((c) => !c.archived);
  const set = (i: number, patch: Partial<Step>) => onSteps(steps.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const same = (name: string) => open.find((c) => c.name.toLowerCase() === name.trim().toLowerCase());
  // Typing "Cutting" picks the Cutting section by itself, until another one is chosen.
  const rename = (i: number, name: string) => { const x = steps[i]!, auto = !x.workCenterId || same(x.name)?.id === x.workCenterId; set(i, { name, ...(auto ? { workCenterId: same(name)?.id ?? "" } : {}) }); };
  const add = (name: string) => onSteps([...steps, { ...blankStep(), name, workCenterId: same(name)?.id ?? "" }]);
  const remove = (i: number) => { onSteps(steps.filter((_, j) => j !== i)); onLines(lines.map((l) => (Number(l.step) === i + 1 ? { ...l, step: "" } : Number(l.step) > i + 1 ? { ...l, step: String(Number(l.step) - 1) } : l))); };
  const makeCenter = async (i: number) => {
    setBusy(true); setErr(undefined);
    try { const r = await production.addWorkCenter(s.team.id, { name: steps[i]!.name.trim() }) as { id: string }; await centers.reload(); set(i, { workCenterId: r.id }); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  const left = NAMES.filter((n) => !steps.some((x) => x.name.trim().toLowerCase() === n.toLowerCase()));
  return (
    <div className="stack" style={{ gap: 10 }}>
      {steps.map((x, i) => (
        <div key={i} style={box}>
          <div style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
            <div style={{ flex: 1, minWidth: 0 }}><Input label={`Step ${i + 1}`} list="step-names" value={x.name} maxLength={120} placeholder="Cutting" onChange={(e) => rename(i, e.target.value)} /></div>
            <button type="button" className="iconbtn" aria-label={`Remove step ${i + 1}`} onClick={() => remove(i)}>×</button>
          </div>
          <StepPlace outside={x.outside} party={x.jobParty} rate={x.jobRate} onOutside={(outside) => set(i, { outside })} onParty={(p) => set(i, { jobPartyId: p.id, jobParty: p.name })} onRate={(jobRate) => set(i, { jobRate })} />
          {!x.outside && <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 8 }}>
            <Sel label="Section" value={x.workCenterId} onChange={(e) => set(i, { workCenterId: e.target.value, employeeId: "" })}><option value="">Not set</option>{(centers.data ?? []).filter((c) => !c.archived || c.id === x.workCenterId).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Sel>
            <Input label="Minutes (a guide)" type="number" min={0} step="1" inputMode="decimal" value={x.minutes} onChange={(e) => set(i, { minutes: e.target.value })} />
          </div>}
          {!x.outside && (x.name.trim() || x.workCenterId) && <StepDoer people={people.data} center={(centers.data ?? []).find((c) => c.id === x.workCenterId) ?? null} value={x.employeeId} onChange={give ? (employeeId) => set(i, { employeeId }) : undefined} onPeople={people.reload} />}
          <Area label="Instructions (optional)" rows={2} maxLength={1000} value={x.instructions} placeholder="What to take care of in this step" onChange={(e) => set(i, { instructions: e.target.value })} />
          <StepFiles label={`Files of step ${i + 1}`} files={x.files} onFiles={(files) => set(i, { files })} />
          {centers.data && !x.outside && x.name.trim() && !x.workCenterId && !same(x.name) && s.can("production", "create") && <span className="sub">There is no {x.name.trim()} section yet. <button type="button" className="lnk" disabled={busy} onClick={() => void makeCenter(i)}>Add it</button></span>}
        </div>
      ))}
      <datalist id="step-names">{NAMES.map((n) => <option key={n} value={n} />)}</datalist>
      <Err>{err ?? centers.error ?? people.error}</Err>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {steps.length === 0 && left.slice(0, 5).map((n) => <Btn key={n} kind="secondary" onClick={() => add(n)}>{n}</Btn>)}
        {steps.length < 20 && <Btn kind="soft" icon="plus" onClick={() => add("")}>Add a step</Btn>}
      </div>
    </div>
  );
}

/** `have` shows what stock holds of each linked material; `rates` asks for the cost (a bill of materials does, an order takes it from the product). */
export function LinesEditor({ lines, onLines, steps, rates, have }: { lines: Line[]; onLines: (l: Line[]) => void; steps: Step[]; rates?: boolean; have?: Record<string, number> }) {
  const s = useSession();
  const set = (i: number, patch: Partial<Line>) => onLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  return (
    <div className="stack" style={{ gap: 10 }}>
      {lines.map((l, i) => {
        const h = l.variantId ? have?.[l.variantId] : undefined;
        return (
          <div key={i} className="bom-line" style={box}>
            <div style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
              <div style={{ flex: 1, minWidth: 0 }}><VariantPick tid={s.team.id} label="Material from your stock" value={l.variantId} current={l.label || l.component} onChange={(id, label, unit) => set(i, { variantId: id, label, component: !l.component || l.component === l.label ? label : l.component, ...(id && unit ? { unit } : {}) })} /></div>
              <button type="button" className="iconbtn" aria-label={`Remove material ${i + 1}`} onClick={() => onLines(lines.filter((_, j) => j !== i))}>×</button>
            </div>
            <Input label="Name" value={l.component} maxLength={120} placeholder="Cotton cloth" onChange={(e) => set(i, { component: e.target.value })} />
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(96px, 1fr))", gap: 8 }}>
              <Input label="Quantity" type="number" min={0} step="any" inputMode="decimal" value={l.qty} onChange={(e) => set(i, { qty: e.target.value })} />
              <Input label="Unit" value={l.unit} maxLength={12} onChange={(e) => set(i, { unit: e.target.value })} />
              {rates && <Input label="Rate" type="number" min={0} step="0.01" inputMode="decimal" value={l.rate} onChange={(e) => set(i, { rate: e.target.value })} />}
              {steps.length > 0 && <Sel label="Used in step" value={l.step} onChange={(e) => set(i, { step: e.target.value })}><option value="">At the start</option>{steps.map((x, j) => <option key={j} value={j + 1}>{j + 1}. {x.name || "Step"}</option>)}</Sel>}
            </div>
            {h !== undefined && <span className={Number(l.qty) > h ? "err" : "sub"} style={{ margin: 0 }}>In stock {h} {l.unit}{Number(l.qty) > h ? `, short by ${round(Number(l.qty) - h)}` : ""}</span>}
          </div>
        );
      })}
      {lines.length < 60 && <div><Btn kind="soft" icon="plus" onClick={() => onLines([...lines, blankLine()])}>Add material</Btn></div>}
    </div>
  );
}
