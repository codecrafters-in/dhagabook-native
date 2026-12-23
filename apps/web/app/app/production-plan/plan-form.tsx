"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { BomRow, PlanDetail } from "@dhagabook/shared";
import { Btn, Card, Input, PageHead, Sel } from "../../components/ds";
import { production } from "../../lib/ext-api";
import { stock } from "../../lib/api";
import { useSession } from "../session";
import { Err, VariantPick, errMsg, useGodowns } from "../_ext/ui";
import { LinesEditor, StepsEditor, linesOf, recipeBody, recipeError, stepsOf, type Line, type Step } from "../_ext/recipe";

export type Seed = { variantId: string; label: string; bomId: string; qty: string };

/**
 * New production, or a change to one that has not started. The materials and steps are filled in from the product's bill of materials and can be changed
 * for this order; a product with no bill gets them typed here, and they can be kept as its bill for next time.
 */
export function PlanForm({ d, seed, boms }: { d?: PlanDetail; seed?: Seed; boms: BomRow[] }) {
  const s = useSession(), router = useRouter(), godowns = useGodowns(s.team.id), p = d?.plan;
  const inhouse = (variant: string, keep = "") => boms.filter((b) => (b.active || b.id === keep) && b.makeBy !== "jobwork" && !!variant && b.outputVariantId === variant);
  const first = (() => {
    const v = seed?.variantId ?? "", mine = inhouse(v), b = mine.find((x) => x.id === seed?.bomId) ?? (mine.length === 1 ? mine[0] : undefined), q = seed?.qty || (b ? String(b.outputQty) : "");
    const times = b ? (Number(q) || b.outputQty) / (b.outputQty || 1) : 1;
    return { bomId: b?.id ?? "", qty: q, lines: b ? linesOf(b.lines, times) : [], steps: b ? stepsOf(b.operations, times) : [] };
  })();
  const [out, setOut] = useState({ id: p?.outputVariantId ?? seed?.variantId ?? "", label: p?.item ?? seed?.label ?? "" });
  const [bomId, setBomId] = useState(p?.bomId ?? first.bomId), [qty, setQty] = useState(p ? String(p.qty) : first.qty), [due, setDue] = useState(p?.dueDate ?? ""), [godown, setGodown] = useState(p?.godownId ?? ""), [note, setNote] = useState(p?.note ?? "");
  const [lines, setLines] = useState<Line[]>(d ? linesOf(d.lines) : first.lines), [steps, setSteps] = useState<Step[]>(d ? stepsOf(d.steps) : first.steps);
  // The quantity the amounts on screen are for: changing "How many" scales them from here.
  const [forQty, setForQty] = useState(Number(p?.qty ?? first.qty) || 0);
  const [keep, setKeep] = useState(true), [err, setErr] = useState<string>(), [busy, setBusy] = useState(false), [have, setHave] = useState<Record<string, number>>({});
  const mine = inhouse(out.id, p?.bomId ?? ""), byJob = boms.find((b) => b.active && b.makeBy === "jobwork" && !!out.id && b.outputVariantId === out.id), jobOnly = !!byJob && mine.length === 0;
  const chosen = mine.find((b) => b.id === bomId), n = Number(qty) > 0 ? Number(qty) : 0;

  const fill = (b: BomRow | undefined, q: string) => {
    setBomId(b?.id ?? "");
    const k = Number(q) > 0 ? Number(q) : b?.outputQty ?? 0;
    if (b) { const t = k / (b.outputQty || 1); setLines(linesOf(b.lines, t)); setSteps(stepsOf(b.operations, t)); setQty(String(k)); setForQty(k); }
  };
  const pick = (id: string, label: string) => {
    setOut({ id, label });
    const m = inhouse(id);
    if (m.length === 1) fill(m[0], qty); else { setBomId(""); if (chosen) { setLines([]); setSteps([]); } }
  };
  const setHowMany = (v: string) => {
    setQty(v);
    const q = Number(v);
    if (!(q > 0)) return;
    if (forQty > 0 && q !== forQty) {
      const t = (x: string) => (Number(x) > 0 ? String(Math.round((Number(x) * q / forQty) * 1000) / 1000) : x);
      setLines(lines.map((l) => ({ ...l, qty: t(l.qty) }))); setSteps(steps.map((x) => ({ ...x, minutes: t(x.minutes) })));
    }
    setForQty(q);
  };
  const ids = [...new Set(lines.map((l) => l.variantId).filter(Boolean))].sort().join(",");
  useEffect(() => {
    let live = true;
    void Promise.all(ids.split(",").filter(Boolean).map((v) => stock.variants(s.team.id, "", godown || undefined, undefined, v).then((r) => [v, r[0]?.qty ?? 0] as const, () => null))).then((r) => { if (live) setHave(Object.fromEntries(r.filter((x) => !!x))); });
    return () => { live = false; };
  }, [ids, godown, s.team.id]);

  const body = recipeBody(lines, steps);
  const short = body.lines.filter((l) => l.variantId && have[l.variantId] !== undefined && l.qty > have[l.variantId]!).length;
  const canKeep = !d && !chosen && mine.length === 0 && !!out.id && body.lines.length > 0;
  const save = async () => {
    if (!out.id && !p) return setErr("Choose the product to make.");
    if (!(n > 0)) return setErr("Enter how many to make.");
    const bad = recipeError(lines);
    if (bad) return setErr(bad);
    setBusy(true); setErr(undefined);
    const b = { item: out.label || chosen?.name || p?.item || "", bomId: bomId || null, qty: n, dueDate: due || null, note, godownId: godown || null, outputVariantId: out.id || null, ...body };
    try {
      if (p) await production.setPlan(s.team.id, p.id, b);
      router.replace(`/app/production-plan/${p ? p.id : (await production.addPlan(s.team.id, { ...b, saveBom: canKeep && keep }) as { id: string }).id}`);
    } catch (e) { setErr(errMsg(e)); setBusy(false); }
  };
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (!busy && !jobOnly) void save(); }}>
      <PageHead title={p ? `Change ${p.number}` : "New production"} crumbs={[{ href: "/app/production-plan", label: "Production" }, ...(p ? [{ href: `/app/production-plan/${p.id}`, label: p.number }, { label: "Change" }] : [{ label: "New" }])]}>
        <Btn type="submit" busy={busy} disabled={jobOnly}>{p ? "Save" : "Create"}</Btn>
      </PageHead>
      <Err>{err}</Err>
      <div className="sl-form">
        <div className="col">
          <Card title="What to make">
            <div className="stack" style={{ gap: 12 }}>
              <VariantPick tid={s.team.id} label="Product to make" value={out.id} current={out.label} required onChange={pick} />
              {mine.length > 1 && <Sel label="Which bill of materials?" value={bomId} onChange={(e) => fill(mine.find((x) => x.id === e.target.value), qty)}><option value="">None, I will type it</option>{mine.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Sel>}
              {jobOnly && (
                <div className="warnbox" role="note" style={{ display: "grid", gap: 8 }}>
                  <span><b>{out.label}</b> is made by an outside party{byJob.jobParty ? ` (${byJob.jobParty})` : ""}, so it is sent for job work, not made here.</span>
                  <span><Btn onClick={() => router.push(`/app/job-work/new?variant=${out.id}&label=${encodeURIComponent(out.label)}&bom=${byJob.id}`)}>Send for job work</Btn></span>
                </div>
              )}
              <div className="fgrid">
                <Input label="How many" type="number" min={0} step="any" inputMode="decimal" value={qty} onChange={(e) => setHowMany(e.target.value)} />
                <Input label="Needed by (optional)" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
                {godowns.length > 1 && <Sel label="Make in godown" value={godown} onChange={(e) => setGodown(e.target.value)}><option value="">Usual godown</option>{godowns.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</Sel>}
                <Input label="Note (optional)" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
              </div>
            </div>
          </Card>
          {!jobOnly && <Card title="Steps" sub="The work in order: Cutting, then Stitching. Each step goes to the people of its section, from Work centers. No steps? Then start and finish the order from its own page.">
            <StepsEditor steps={steps} onSteps={setSteps} lines={lines} onLines={setLines} give />
          </Card>}
          {!jobOnly && <Card title="Materials" sub={n ? `What is used for all ${n}, not for one piece.` : "What is used for the whole order, not for one piece."}>
            <LinesEditor lines={lines} onLines={setLines} steps={steps} have={have} />
          </Card>}
        </div>
        <div className="sl-side">
          <Card title="This order">
            <div className="sl-rows">
              <div className="tr"><span>To make</span><strong>{n || "Not set"}</strong></div>
              <div className="tr"><span>Steps</span><strong>{body.operations.length || "None"}</strong></div>
              <div className="tr"><span>Materials</span><strong>{body.lines.length || "None"}</strong></div>
              {short > 0 && <div className="tr"><span>Short in stock</span><strong style={{ color: "var(--red)" }}>{short}</strong></div>}
            </div>
            {chosen && <p className="sub" style={{ margin: "10px 0 0" }}>Filled in from the bill of materials {chosen.name}. Changes here are for this order only.</p>}
            {canKeep && <label style={{ display: "flex", gap: 8, alignItems: "flex-start", marginTop: 10 }}><input type="checkbox" className="xt-cb" checked={keep} onChange={(e) => setKeep(e.target.checked)} /><span>Keep these materials and steps as the bill of materials of this product, for next time</span></label>}
          </Card>
          {short > 0 && <p className="warnbox" role="note">{short} material{short > 1 ? "s are" : " is"} short. You can save the order now and buy {short > 1 ? "them" : "it"} before you start.</p>}
          <Card title="What happens next"><div className="sl-rows"><span>The order is saved as Planned.</span><span>Starting it takes the materials out of stock.</span><span>Finishing it adds the good pieces to stock.</span></div></Card>
        </div>
      </div>
      <div className="ph-a" style={{ justifyContent: "flex-end", marginTop: 20 }}>
        <Btn kind="secondary" onClick={() => router.push(p ? `/app/production-plan/${p.id}` : "/app/production-plan")}>Cancel</Btn>
        <Btn type="submit" busy={busy} disabled={jobOnly}>{p ? "Save" : "Create"}</Btn>
      </div>
    </form>
  );
}
