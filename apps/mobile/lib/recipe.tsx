import { useState } from "react";
import { Pressable, View } from "react-native";
import type { ShopPerson, WorkCenterRow } from "@dhagabook/shared";
import { api } from "./client";
import { friendlyError } from "./errors";
import { useLoad } from "./hooks";
import { Ico } from "./icons";
import { VariantSelect } from "./prod-ui";
import { blankLine, blankStep, dropStep, type Line, type Step } from "./recipe-logic";
import { StepPlace } from "./outside";
import { StepDoer, StepFiles } from "./steps";
import { Button, Field, Note, Txt, t } from "./ui";
import { Select } from "./ui-forms";

const NAMES = ["Cutting", "Stitching", "Dyeing", "Printing", "Embroidery", "Washing", "Finishing and packing"];
const box = { borderWidth: 1, borderColor: t.line, borderRadius: 14, padding: 12, gap: 10 } as const;
const Head = ({ title, onRemove, what }: { title: string; onRemove: () => void; what: string }) => (
  <View style={{ flexDirection: "row", alignItems: "center", marginRight: -8, marginTop: -6 }}><Txt size={14} weight="700" style={{ flex: 1 }}>{title}</Txt><Pressable accessibilityRole="button" accessibilityLabel={`Remove ${what}`} onPress={onRemove} style={{ width: 44, height: 40, alignItems: "center", justifyContent: "center" }}><Ico n="trash" size={18} color={t.muted} /></Pressable></View>
);

/** The work in order. `give`: a step can be given to one person (on an order only). */
export function StepsEditor({ steps, onSteps, lines, onLines, give }: { steps: Step[]; onSteps: (s: Step[]) => void; lines: Line[]; onLines: (l: Line[]) => void; give?: boolean }) {
  const centers = useLoad(() => api.get<WorkCenterRow[]>("/work-centers").catch(() => [] as WorkCenterRow[])), people = useLoad(() => (give ? api.get<ShopPerson[]>("/shop-floor/people").catch(() => []) : Promise.resolve([] as ShopPerson[])));
  const [err, setErr] = useState(""), all = centers.data ?? [], open = all.filter((c) => !c.archived);
  const same = (name: string) => open.find((c) => c.name.toLowerCase() === name.trim().toLowerCase());
  const set = (i: number, p: Partial<Step>) => onSteps(steps.map((x, j) => (j === i ? { ...x, ...p } : x)));
  // Typing "Cutting" picks the Cutting section by itself, until another one is chosen.
  const rename = (i: number, name: string) => { const x = steps[i]!, auto = !x.workCenterId || same(x.name)?.id === x.workCenterId; set(i, { name, ...(auto ? { workCenterId: same(name)?.id ?? "" } : {}) }); };
  const add = (name: string) => onSteps([...steps, { ...blankStep(), name, workCenterId: same(name)?.id ?? "" }]);
  const makeCenter = async (i: number) => { setErr(""); try { const r = await api.post<{ id: string }>("/work-centers", { name: steps[i]!.name.trim() }); centers.reload(); set(i, { workCenterId: r.id }); } catch (x) { setErr(friendlyError(x)); } };
  const left = NAMES.filter((n) => !steps.some((x) => x.name.trim().toLowerCase() === n.toLowerCase()));
  return (
    <>
      {steps.map((x, i) => (
        <View key={i} style={box}>
          <Head title={`Step ${i + 1}`} what={`step ${i + 1}`} onRemove={() => { onSteps(steps.filter((_, j) => j !== i)); onLines(dropStep(lines, i)); }} />
          <Field label="Work" value={x.name} onChangeText={(v) => rename(i, v)} placeholder="Cutting" autoCapitalize="words" maxLength={120} />
          <StepPlace value={x} onChange={(p) => set(i, p)} />
          {x.outside ? null : <View style={{ flexDirection: "row", gap: 8 }}>
            <View style={{ flex: 1.6 }}><Select label="Section" value={x.workCenterId} onChange={(v) => set(i, { workCenterId: v, employeeId: "" })} allowEmpty emptyLabel="Not set" placeholder="Not set" options={all.filter((c) => !c.archived || c.id === x.workCenterId).map((c) => ({ value: c.id, label: c.name }))} /></View>
            <View style={{ flex: 1 }}><Field label="Minutes" value={x.minutes} onChangeText={(v) => set(i, { minutes: v })} keyboardType="decimal-pad" placeholder="0" /></View>
          </View>}
          {centers.data && !x.outside && x.name.trim() && !x.workCenterId && !same(x.name) ? <Pressable accessibilityRole="button" onPress={() => void makeCenter(i)} style={{ minHeight: 40, justifyContent: "center" }}><Txt size={13} weight="600" tone={t.primary}>Add {x.name.trim()} as a new section</Txt></Pressable> : null}
          {give && !x.outside && (x.name.trim() || x.workCenterId) ? <StepDoer people={people.data ?? []} center={all.find((c) => c.id === x.workCenterId) ?? null} value={x.employeeId} onChange={(employeeId) => set(i, { employeeId })} /> : null}
          <Field label="Instructions (optional)" value={x.instructions} onChangeText={(v) => set(i, { instructions: v })} multiline maxLength={1000} autoCapitalize="sentences" placeholder="What to take care of in this step" />
          <StepFiles files={x.files} onFiles={(files) => set(i, { files })} />
        </View>
      ))}
      {err ? <Note bad>{err}</Note> : null}
      {steps.length === 0 ? <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{left.slice(0, 5).map((n) => <Pressable key={n} accessibilityRole="button" onPress={() => add(n)} style={{ minHeight: 42, paddingHorizontal: 14, borderRadius: 21, borderWidth: 1, borderColor: t.line, justifyContent: "center" }}><Txt size={14} weight="600">+ {n}</Txt></Pressable>)}</View> : null}
      {steps.length < 20 ? <Button kind="ghost" label="Add a step" onPress={() => add("")} /> : null}
    </>
  );
}

/** The materials. `have`: what stock holds of each; `rates` asks for the cost (a bill of materials does). */
export function LinesEditor({ lines, onLines, steps, rates, have }: { lines: Line[]; onLines: (l: Line[]) => void; steps: Step[]; rates?: boolean; have?: Record<string, number> }) {
  const set = (i: number, p: Partial<Line>) => onLines(lines.map((l, j) => (j === i ? { ...l, ...p } : l)));
  return (
    <>
      {lines.map((l, i) => {
        const h = l.variantId ? have?.[l.variantId] : undefined, short = h !== undefined && Number(l.qty) > h;
        return (
          <View key={i} style={box}>
            <Head title={`Material ${i + 1}`} what={`material ${i + 1}`} onRemove={() => onLines(lines.filter((_, j) => j !== i))} />
            <VariantSelect label="From your stock" none="Not from stock" value={l.variantId} current={l.label || l.component} onChange={(id, label, unit) => set(i, { variantId: id, label, component: !l.component || l.component === l.label ? label : l.component, ...(id && unit ? { unit } : {}) })} />
            <Field label="Name" value={l.component} onChangeText={(v) => set(i, { component: v })} placeholder="Cotton cloth" autoCapitalize="words" maxLength={120} />
            <View style={{ flexDirection: "row", gap: 8 }}>
              <View style={{ flex: 1 }}><Field label="Quantity" value={l.qty} onChangeText={(v) => set(i, { qty: v })} keyboardType="decimal-pad" /></View>
              <View style={{ flex: 1 }}><Field label="Unit" value={l.unit} onChangeText={(v) => set(i, { unit: v })} maxLength={12} /></View>
              {rates ? <View style={{ flex: 1 }}><Field label="Rate (₹)" value={l.rate} onChangeText={(v) => set(i, { rate: v })} keyboardType="decimal-pad" /></View> : null}
            </View>
            {steps.length ? <Select label="Used in step" value={l.step} onChange={(v) => set(i, { step: v })} allowEmpty emptyLabel="At the start" placeholder="At the start" options={steps.map((x, j) => ({ value: String(j + 1), label: `${j + 1}. ${x.name || "Step"}` }))} /> : null}
            {h !== undefined ? <Note bad={short}>In stock {h} {l.unit}{short ? `, short by ${Math.round((Number(l.qty) - h) * 1000) / 1000}` : ""}</Note> : null}
          </View>
        );
      })}
      {lines.length < 60 ? <Button kind="ghost" label="Add material" onPress={() => onLines([...lines, blankLine()])} /> : null}
    </>
  );
}
