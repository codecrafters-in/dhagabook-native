"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { BomRow } from "@dhagabook/shared";
import { Btn, Card, Input, PageHead, Sel } from "../../components/ds";
import { PartyPicker } from "../../components/party-picker";
import { production } from "../../lib/ext-api";
import { useReturn } from "../../lib/use-return";
import { useSession } from "../session";
import { Err, Suggest, VariantPick, errMsg, rs, useLoad } from "../_ext/ui";

type Line = { component: string; qty: string; unit: string; rate: string; variantId: string; label: string; step: string };
type Step = { name: string; workCenterId: string; minutes: string };
const blankLine = (): Line => ({ component: "", qty: "", unit: "m", rate: "", variantId: "", label: "", step: "" });

/** New or changed bill of materials, as a page like a new quotation: the product and who makes it on the left, what goes into it below, the cost on the right. */
export function BomForm({ row, seed, others, back }: { row?: BomRow; seed?: { id: string; label: string }; others: BomRow[]; back?: boolean }) {
  const s = useSession(), router = useRouter(), goBack = useReturn();
  const [f, setF] = useState({ name: row?.name ?? seed?.label ?? "", outputQty: String(row?.outputQty ?? 1), unit: row?.unit ?? "pcs", note: row?.note ?? "", workType: row?.workType ?? "" });
  const [makeBy, setMakeBy] = useState<"inhouse" | "jobwork">(row?.makeBy ?? "inhouse"), [party, setParty] = useState({ id: row?.jobPartyId ?? "", name: row?.jobParty ?? "" });
  const [lines, setLines] = useState<Line[]>(row?.lines.map((l) => ({ component: l.component, qty: String(l.qty), unit: l.unit, rate: String(l.rate), variantId: l.variantId ?? "", label: "", step: l.step ? String(l.step) : "" })) ?? [blankLine()]);
  const [steps, setSteps] = useState<Step[]>((row?.operations ?? []).map((o) => ({ name: o.name, workCenterId: o.workCenterId ?? "", minutes: String(o.minutes || "") })));
  const centers = useLoad(() => production.workCenters(s.team.id), [s.team.id]);
  const setStep = (i: number, k: keyof Step, v: string) => setSteps(steps.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  const [out, setOut] = useState({ id: row?.outputVariantId ?? seed?.id ?? "", label: seed?.label ?? "" });
  const [err, setErr] = useState<string>(), [busy, setBusy] = useState(false);
  const set = (i: number, k: keyof Line, v: string) => setLines(lines.map((l, j) => (j === i ? { ...l, [k]: v } : l)));
  const link = (i: number, id: string, label: string) => setLines(lines.map((l, j) => (j === i ? { ...l, variantId: id, label, component: l.component || label } : l)));
  const filled = lines.filter((l) => l.component.trim());
  const cost = Math.round(filled.reduce((a, l) => a + (Number(l.qty) || 0) * (Number(l.rate) || 0), 0) * 100) / 100;
  const save = async () => {
    if (!out.id) return setErr("Choose the finished product first. A bill of materials is always made for one product.");
    if (!filled.length) return setErr("Add at least one component.");
    setBusy(true); setErr(undefined);
    const b = { name: f.name, outputQty: Number(f.outputQty), unit: f.unit, note: f.note, lines: filled.map((l) => ({ component: l.component, qty: Number(l.qty), unit: l.unit, rate: Number(l.rate) || 0, variantId: l.variantId || null, step: makeBy === "inhouse" && Number(l.step) >= 1 && Number(l.step) <= steps.length ? Number(l.step) : null })), operations: makeBy === "inhouse" ? steps.filter((x) => x.name.trim()).map((x) => ({ name: x.name.trim(), workCenterId: x.workCenterId || null, minutes: Number(x.minutes) || 0 })) : [], outputVariantId: out.id || null, makeBy, jobPartyId: makeBy === "jobwork" ? party.id || null : null, workType: makeBy === "jobwork" ? f.workType : "" };
    try {
      if (row) await production.setBom(s.team.id, row.id, b); else await production.addBom(s.team.id, b);
      // Coming from a production order or a job that needed this bill: go back and make it.
      if (back) router.push(`/app/${makeBy === "jobwork" ? "job-work" : "production-plan"}/new?variant=${out.id}&label=${encodeURIComponent(out.label || f.name)}`); else goBack("/app/bom");
    } catch (e) { setErr(errMsg(e)); setBusy(false); }
  };
  const label = out.label || f.name;
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (!busy) void save(); }}>
      <PageHead title={row ? `Edit ${row.name}` : "New bill of materials"} crumbs={[{ label: "Bill of materials", href: "/app/bom" }, { label: row ? "Edit" : "New" }]}>
        <Btn type="submit" busy={busy}>Save</Btn>
      </PageHead>
      <Err>{err}</Err>
      <div className="sl-form">
        <div className="col">
          <Card title="What it makes">
            <div className="stack" style={{ gap: 12 }}>
              <VariantPick tid={s.team.id} label="Finished product (the product this makes)" required value={out.id} current={out.label || f.name || "Linked item"} onChange={(id, l) => { setOut({ id, label: l }); setF((x) => ({ ...x, name: !x.name || x.name === out.label ? l || x.name : x.name })); }} />
              <Suggest label="This product already has a bill of materials, open it instead:" options={others.filter((o) => !!out.id && o.outputVariantId === out.id && o.id !== row?.id).map((o) => ({ text: o.name, onUse: () => router.push(`/app/bom/${o.id}/edit`) }))} />
              <div className="fgrid c3">
                <Input label="Item name" value={f.name} maxLength={120} onChange={(e) => setF({ ...f, name: e.target.value })} />
                <Input label="Makes" type="number" min={0} step="0.01" value={f.outputQty} onChange={(e) => setF({ ...f, outputQty: e.target.value })} />
                <Input label="Unit" value={f.unit} maxLength={12} onChange={(e) => setF({ ...f, unit: e.target.value })} />
              </div>
            </div>
          </Card>
          <Card title="Who makes it">
            <div className="fgrid c3">
              <Sel label="Made" value={makeBy} onChange={(e) => setMakeBy(e.target.value as "inhouse" | "jobwork")}><option value="inhouse">In my own place (production)</option><option value="jobwork">Outside party (job work)</option></Sel>
              {makeBy === "jobwork" && <PartyPicker label="Usual party (optional)" kind="vendor" value={party.name} onPick={(p) => setParty({ id: p.id, name: p.name })} />}
              {makeBy === "jobwork" && <Input label="Work" list="bom-work" value={f.workType} maxLength={60} placeholder="Stitching" onChange={(e) => setF({ ...f, workType: e.target.value })} />}
            </div>
            <datalist id="bom-work">{["Dyeing", "Block print", "Screen print", "Embroidery", "Washing", "Stitching"].map((w) => <option key={w} value={w} />)}</datalist>
            <p className="sub" style={{ margin: "10px 0 0" }}>{makeBy === "jobwork" ? "These materials are sent to the party. Use Start job work to send them, and the finished item comes into stock when it is received." : "These materials are used up when you make it in your own place, with a production order."}</p>
          </Card>
          {makeBy === "inhouse" && (
            <Card title="Process (steps)" sub="The work in order, for example Cutting, then Stitching, then Finishing. Each step goes to its section, and the people there see only their own orders on the Shop floor.">
              <div className="stack" style={{ gap: 10 }}>
                {steps.map((x, i) => (
                  <div key={i} style={{ border: "1px solid var(--line)", borderRadius: 10, padding: 10, display: "grid", gap: 8 }}>
                    <div style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
                      <div style={{ flex: 1, minWidth: 0 }}><Input label={`Step ${i + 1}`} list="bom-steps" value={x.name} placeholder="Cutting" onChange={(e) => setStep(i, "name", e.target.value)} /></div>
                      <button type="button" className="iconbtn" aria-label={`Remove step ${i + 1}`} onClick={() => { setSteps(steps.filter((_, j) => j !== i)); setLines(lines.map((l) => (Number(l.step) === i + 1 ? { ...l, step: "" } : Number(l.step) > i + 1 ? { ...l, step: String(Number(l.step) - 1) } : l))); }}>×</button>
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 8 }}>
                      <Sel label="Section (work center)" value={x.workCenterId} onChange={(e) => setStep(i, "workCenterId", e.target.value)}><option value="">Choose</option>{(centers.data ?? []).filter((c) => !c.archived || c.id === x.workCenterId).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Sel>
                      <Input label="Minutes (a guide)" type="number" min={0} step="1" inputMode="decimal" value={x.minutes} onChange={(e) => setStep(i, "minutes", e.target.value)} />
                    </div>
                  </div>
                ))}
                <datalist id="bom-steps">{["Cutting", "Stitching", "Dyeing", "Printing", "Embroidery", "Washing", "Finishing and packing"].map((w) => <option key={w} value={w} />)}</datalist>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}><Btn kind="soft" icon="plus" onClick={() => setSteps([...steps, { name: "", workCenterId: "", minutes: "" }])}>Add a step</Btn>{centers.data && centers.data.length === 0 && <span className="sub">No sections yet. <a className="lnk" href="/app/work-centers">Add Cutting, Dyeing… first</a>.</span>}</div>
              </div>
            </Card>
          )}
          <Card title="Components" sub={`Link each component to a stock item, so it is used up from stock when an order is made.${filled.length > 0 ? ` ${filled.filter((l) => l.variantId).length} of ${filled.length} linked.` : ""}`}>
            <div className="stack" style={{ gap: 10 }}>
              {lines.map((l, i) => (
                <div key={i} className="bom-line" style={{ border: "1px solid var(--line)", borderRadius: 10, padding: 10, display: "grid", gap: 10 }}>
                  <div style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
                    <div style={{ flex: 1, minWidth: 0 }}><Input label="Component" value={l.component} onChange={(e) => set(i, "component", e.target.value)} /></div>
                    <button type="button" className="iconbtn" aria-label={`Remove component ${i + 1}`} onClick={() => setLines(lines.filter((_, j) => j !== i))}>×</button>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(96px, 1fr))", gap: 8 }}>
                    <Input label="Qty" type="number" min={0} step="0.01" inputMode="decimal" value={l.qty} onChange={(e) => set(i, "qty", e.target.value)} />
                    <Input label="Unit" value={l.unit} onChange={(e) => set(i, "unit", e.target.value)} />
                    <Input label="Rate" type="number" min={0} step="0.01" inputMode="decimal" value={l.rate} onChange={(e) => set(i, "rate", e.target.value)} />
                  </div>
                  {makeBy === "inhouse" && steps.length > 0 && <Sel label="Used in step" value={l.step} onChange={(e) => set(i, "step", e.target.value)}><option value="">Whole order</option>{steps.map((x, j) => <option key={j} value={j + 1}>{j + 1}. {x.name || "Step"}</option>)}</Sel>}
                  <VariantPick tid={s.team.id} label="Stock item" value={l.variantId} current={l.label || l.component} onChange={(id, lb) => link(i, id, lb)} />
                </div>
              ))}
              <div><Btn kind="soft" icon="plus" onClick={() => setLines([...lines, blankLine()])}>Add component</Btn></div>
            </div>
          </Card>
          <Card><Input label="Note" value={f.note} maxLength={300} onChange={(e) => setF({ ...f, note: e.target.value })} /></Card>
        </div>
        <div className="sl-side">
          <Card title="Cost of one batch">
            <div className="sl-rows">
              <div className="tr"><span>{label || "This product"}</span><strong>{f.outputQty || 1} {f.unit}</strong></div>
              <div className="tr"><span>{filled.length} component{filled.length === 1 ? "" : "s"}</span><strong>{rs(cost)}</strong></div>
              {Number(f.outputQty) > 0 && <div className="tr"><span>Per {f.unit || "piece"}</span><strong>{rs(Math.round((cost / Number(f.outputQty)) * 100) / 100)}</strong></div>}
            </div>
          </Card>
          <Card title="What happens next"><div className="sl-rows"><span>{makeBy === "jobwork" ? "Start job work from the list sends these materials to the party." : "New production on this product counts these materials and takes them out of stock when it starts."}</span></div></Card>
        </div>
      </div>
      <div className="ph-a" style={{ justifyContent: "flex-end", marginTop: 20 }}>
        <Btn kind="secondary" onClick={() => goBack("/app/bom")}>Cancel</Btn>
        <Btn type="submit" busy={busy}>Save</Btn>
      </div>
    </form>
  );
}
