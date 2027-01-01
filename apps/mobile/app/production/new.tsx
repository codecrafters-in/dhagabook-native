import { useEffect, useState } from "react";
import { View } from "react-native";
import { router, useLocalSearchParams, type Href } from "expo-router";
import type { BomRow, PlanDetail } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { friendlyError } from "../../lib/errors";
import { useLoad } from "../../lib/hooks";
import { GodownSelect, VariantSelect } from "../../lib/prod-ui";
import { LinesEditor, StepsEditor } from "../../lib/recipe";
import { linesOf, recipeBody, recipeError, scale, stepsOf, stepsOfBom, usualBom, type Line, type Step } from "../../lib/recipe-logic";
import { Toggle } from "../../lib/ui-items";
import { DateField, Select } from "../../lib/ui-forms";
import { Async, Button, Card, Field, Note, Screen } from "../../lib/ui";

type Seed = { id?: string; bomId?: string; variantId?: string; item?: string; qty?: string };
/** New production, or a change to one that has not started (?id=). The materials and steps come from the product's bill of materials and can be changed for this order. */
export default function PlanForm() {
  const p = useLocalSearchParams<Seed>();
  const load = useLoad(async () => ({ boms: await api.get<BomRow[]>("/boms"), d: p.id ? await api.get<PlanDetail>(`/production-plans/${p.id}`) : undefined }), [p.id]);
  return <Screen title={p.id ? "Change production" : "New production"} back={p.id ? `/production/${p.id}` : "/production"}><Async load={load}>{({ boms, d }) => <Form boms={boms} d={d} seed={p} />}</Async></Screen>;
}

function Form({ boms, d, seed }: { boms: BomRow[]; d?: PlanDetail; seed: Seed }) {
  const p = d?.plan, billsOf = (v: string) => boms.filter((b) => (b.active || b.id === p?.bomId) && !!v && b.outputVariantId === v);
  const first = (() => {
    const mine = billsOf(seed.variantId ?? ""), b = mine.find((x) => x.id === seed.bomId) ?? usualBom(mine), q = seed.qty || (b ? String(b.outputQty) : ""), times = b ? (Number(q) || b.outputQty) / (b.outputQty || 1) : 1;
    return { bomId: b?.id ?? "", qty: q, lines: b ? linesOf(b.lines, times) : [], steps: b ? stepsOfBom(b, times) : [] };
  })();
  const [out, setOut] = useState({ id: p?.outputVariantId ?? seed.variantId ?? "", label: p?.item ?? seed.item ?? "" }), [bomId, setBomId] = useState(p?.bomId ?? first.bomId), [qty, setQty] = useState(p ? String(p.qty) : first.qty);
  const [due, setDue] = useState(p?.dueDate ?? ""), [godown, setGodown] = useState(p?.godownId ?? ""), [note, setNote] = useState(p?.note ?? "");
  const [lines, setLines] = useState<Line[]>(d ? linesOf(d.lines) : first.lines), [steps, setSteps] = useState<Step[]>(d ? stepsOf(d.steps) : first.steps);
  const [forQty, setForQty] = useState(Number(p?.qty ?? first.qty) || 0), [keep, setKeep] = useState(true), [have, setHave] = useState<Record<string, number>>({}), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const mine = billsOf(out.id), chosen = mine.find((b) => b.id === bomId), n = Number(qty) > 0 ? Number(qty) : 0;

  const fill = (b: BomRow | undefined, q: string) => {
    setBomId(b?.id ?? "");
    if (!b) return;
    const k = Number(q) > 0 ? Number(q) : b.outputQty, times = k / (b.outputQty || 1);
    setLines(linesOf(b.lines, times)); setSteps(stepsOfBom(b, times)); setQty(String(k)); setForQty(k);
  };
  const pick = (id: string, label: string) => { setOut({ id, label }); const m = usualBom(billsOf(id)); if (m) fill(m, qty); else { setBomId(""); if (chosen) { setLines([]); setSteps([]); } } };
  const howMany = (v: string) => {
    setQty(v);
    const q = Number(v);
    if (!(q > 0)) return;
    if (forQty > 0 && q !== forQty) { setLines(lines.map((l) => ({ ...l, qty: scale(l.qty, forQty, q) }))); setSteps(steps.map((x) => ({ ...x, minutes: scale(x.minutes, forQty, q) }))); }
    setForQty(q);
  };
  const ids = [...new Set(lines.map((l) => l.variantId).filter(Boolean))].sort().join(",");
  useEffect(() => {
    let live = true;
    void Promise.all(ids.split(",").filter(Boolean).map((v) => api.get<{ qty?: number }[]>("/stock/variants", { q: "", variantId: v, godownId: godown || undefined }).then((r) => [v, r[0]?.qty ?? 0] as const, () => null))).then((r) => { if (live) setHave(Object.fromEntries(r.filter((x) => !!x))); });
    return () => { live = false; };
  }, [ids, godown]);

  const body = recipeBody(lines, steps), short = body.lines.filter((l) => l.variantId && have[l.variantId] !== undefined && l.qty > have[l.variantId]!).length, canKeep = !d && !chosen && mine.length === 0 && !!out.id && body.lines.length > 0;
  const save = async () => {
    const bad = !out.id && !p ? "Choose the product to make." : !n ? "Enter how many to make." : recipeError(lines);
    if (bad) return setErr(bad);
    setBusy(true); setErr("");
    const b = { item: out.label || chosen?.name || p?.item || "", bomId: bomId || null, qty: n, dueDate: due || null, note, godownId: godown || null, outputVariantId: out.id || null, ...body };
    try { const id = p ? (await api.patch(`/production-plans/${p.id}`, b), p.id) : (await api.post<{ id: string }>("/production-plans", { ...b, saveBom: canKeep && keep })).id; router.replace(`/production/${id}` as Href); } catch (x) { setErr(friendlyError(x)); setBusy(false); }
  };
  return (
    <>
      <Card title="What to make">
        <VariantSelect label="Product to make" none="Choose a product" value={out.id} current={out.label} onChange={pick} />
        {mine.length > 1 ? <Select label="Which bill of materials?" value={bomId} onChange={(v) => fill(mine.find((x) => x.id === v), qty)} allowEmpty emptyLabel="None, I will type it" placeholder="None, I will type it" options={mine.map((b) => ({ value: b.id, label: b.name }))} /> : null}
        <Field label="How many" value={qty} onChangeText={howMany} keyboardType="decimal-pad" />
        <DateField label="Needed by (optional)" value={due} onChange={setDue} quick={[7, 15, 30]} optional />
        <GodownSelect label="Make in godown" value={godown} onChange={setGodown} empty="Usual godown" />
        <Field label="Note (optional)" value={note} onChangeText={setNote} maxLength={300} autoCapitalize="sentences" />
      </Card>
      <Card title="Steps" sub="The work in order: Cutting, then Dyeing, then Stitching. For each one choose your own people or an outside party."><StepsEditor steps={steps} onSteps={setSteps} lines={lines} onLines={setLines} give /></Card>
      <Card title="Materials" sub={n ? `What is used for all ${n}, not for one piece.` : "What is used for the whole order, not for one piece."}><LinesEditor lines={lines} onLines={setLines} steps={steps} have={have} /></Card>
      {canKeep ? <Card><Toggle label="Keep as the bill of materials" hint="These materials and steps fill in by themselves next time" value={keep} onChange={setKeep} /></Card> : null}
      {chosen ? <Note>Filled in from the bill of materials {chosen.name}. Changes here are for this order only.</Note> : null}
      {short > 0 ? <Note bad>{short} material{short > 1 ? "s are" : " is"} short. You can save now and buy before you start.</Note> : null}
      {err ? <Note bad>{err}</Note> : null}
      <View><Button label={p ? "Save changes" : "Create"} busy={busy} onPress={() => void save()} /></View>
      <Note>Saved as Planned. Starting takes the materials out of stock; finishing adds the good pieces.{steps.some((x) => x.outside) ? " When an outside step is ready, press Send to party on the order." : ""}</Note>
    </>
  );
}
