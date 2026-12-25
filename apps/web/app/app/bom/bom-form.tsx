"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { BomRow } from "@dhagabook/shared";
import { Btn, Card, Input, PageHead, Sel } from "../../components/ds";
import { PartyPicker } from "../../components/party-picker";
import { production } from "../../lib/ext-api";
import { useReturn } from "../../lib/use-return";
import { useSession } from "../session";
import { Err, Suggest, VariantPick, errMsg, rs } from "../_ext/ui";
import { LinesEditor, StepsEditor, blankLine, linesOf, recipeBody, recipeError, stepsOf, type Line, type Step } from "../_ext/recipe";

/** New or changed bill of materials, as a page like a new quotation: the product and who makes it on the left, what goes into it below, the cost on the right. */
export function BomForm({ row, seed, others, back }: { row?: BomRow; seed?: { id: string; label: string }; others: BomRow[]; back?: boolean }) {
  const s = useSession(), router = useRouter(), goBack = useReturn();
  const [f, setF] = useState({ name: row?.name ?? seed?.label ?? "", outputQty: String(row?.outputQty ?? 1), unit: row?.unit ?? "pcs", note: row?.note ?? "", workType: row?.workType ?? "" });
  const [makeBy, setMakeBy] = useState<"inhouse" | "jobwork">(row?.makeBy ?? "inhouse"), [party, setParty] = useState({ id: row?.jobPartyId ?? "", name: row?.jobParty ?? "" });
  const [lines, setLines] = useState<Line[]>(row ? linesOf(row.lines) : [blankLine()]);
  const [steps, setSteps] = useState<Step[]>(stepsOf(row?.operations ?? []));
  const [out, setOut] = useState({ id: row?.outputVariantId ?? seed?.id ?? "", label: seed?.label ?? "" });
  const [err, setErr] = useState<string>(), [busy, setBusy] = useState(false);
  const filled = lines.filter((l) => l.component.trim());
  const cost = Math.round(filled.reduce((a, l) => a + (Number(l.qty) || 0) * (Number(l.rate) || 0), 0) * 100) / 100;
  const save = async () => {
    if (!out.id) return setErr("Choose the finished product first. A bill of materials is always made for one product.");
    if (!filled.length) return setErr("Add at least one component.");
    const bad = recipeError(lines);
    if (bad) return setErr(bad);
    setBusy(true); setErr(undefined);
    const b = { name: f.name, outputQty: Number(f.outputQty), unit: f.unit, note: f.note, ...recipeBody(lines, makeBy === "inhouse" ? steps : []), outputVariantId: out.id || null, makeBy, jobPartyId: makeBy === "jobwork" ? party.id || null : null, workType: makeBy === "jobwork" ? f.workType : "" };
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
              <StepsEditor steps={steps} onSteps={setSteps} lines={lines} onLines={setLines} />
            </Card>
          )}
          <Card title="Components" sub={`Link each component to a stock item, so it is used up from stock when an order is made.${filled.length > 0 ? ` ${filled.filter((l) => l.variantId).length} of ${filled.length} linked.` : ""}`}>
            <LinesEditor lines={lines} onLines={setLines} steps={makeBy === "inhouse" ? steps : []} rates />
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
