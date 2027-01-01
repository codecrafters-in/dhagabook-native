import { useState } from "react";
import { View } from "react-native";
import { router, useLocalSearchParams, type Href } from "expo-router";
import type { BomRow } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { friendlyError } from "../../lib/errors";
import { useLoad } from "../../lib/hooks";
import { num, WORK_TYPES } from "../../lib/prod-logic";
import { VariantSelect } from "../../lib/prod-ui";
import { LinesEditor, StepsEditor } from "../../lib/recipe";
import { linesOf, recipeBody, recipeError, stepsOf, type Line, type Step } from "../../lib/recipe-logic";
import { PartyDropdown, type PickedParty } from "../../lib/sales-party-picker";
import { Async, Button, Card, Chips, Field, Note, Row, Screen, t } from "../../lib/ui";
import { rupees } from "../../lib/format";
import { KV } from "../../lib/ui-items";

/** New bill of materials, or edit one (?id=): the product, where it is made, its steps and materials. */
export default function BomForm() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const load = useLoad(() => api.get<BomRow[]>("/boms"));
  return (
    <Screen title={id ? "Edit bill of materials" : "New bill of materials"} back={id ? `/bom/${id}` : "/bom"}>
      <Async load={load}>{(rows) => <Form row={rows.find((r) => r.id === id)} others={rows} />}</Async>
    </Screen>
  );
}

function Form({ row, others }: { row?: BomRow; others: BomRow[] }) {
  const [f, setF] = useState({ name: row?.name ?? "", outputQty: String(row?.outputQty ?? 1), unit: row?.unit ?? "pcs", note: row?.note ?? "", workType: row?.workType ?? "" });
  const [makeBy, setMakeBy] = useState<BomRow["makeBy"]>(row?.makeBy ?? "inhouse"), [party, setParty] = useState<PickedParty | null>(row?.jobPartyId ? { id: row.jobPartyId, name: row.jobParty } : null);
  const [lines, setLines] = useState<Line[]>(row ? linesOf(row.lines) : []), [steps, setSteps] = useState<Step[]>(row ? stepsOf(row.operations) : []);
  const [out, setOut] = useState({ id: row?.outputVariantId ?? "", label: row?.name ?? "" }), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const dup = others.filter((o) => !!out.id && o.outputVariantId === out.id && o.id !== row?.id), outside = makeBy === "jobwork";
  const cost = lines.reduce((a, l) => a + num(l.qty) * num(l.rate), 0);
  async function save() {
    const bad = !out.id ? "Choose the finished product." : !lines.some((l) => l.component.trim()) ? "Add at least one material." : !f.name.trim() ? "Choose the product, or write a name." : num(f.outputQty) <= 0 ? "Enter how many one batch makes." : recipeError(lines);
    if (bad) return setErr(bad);
    setBusy(true); setErr("");
    try {
      const body = { name: f.name.trim(), outputQty: num(f.outputQty), unit: f.unit, note: f.note, ...recipeBody(lines, outside ? [] : steps), outputVariantId: out.id || null, makeBy, jobPartyId: outside ? party?.id ?? null : null, workType: outside ? f.workType.trim() : "" };
      const r = row ? await api.patch<BomRow>(`/boms/${row.id}`, body) : await api.post<BomRow>("/boms", body);
      router.replace(`/bom/${row?.id ?? r.id}` as Href);
    } catch (x) { setErr(friendlyError(x)); setBusy(false); }
  }
  return (
    <>
      <Card title="Finished product">
        <VariantSelect label="Product" value={out.id} current={out.label || f.name} onChange={(id, label, unit) => { setF((x) => ({ ...x, name: !x.name || x.name === out.label ? label || x.name : x.name, ...(id && unit ? { unit } : {}) })); setOut({ id, label }); }} />
        {dup.length > 0 ? <><Note>This product already has a bill of materials. Tap to open it.</Note>{dup.map((d) => <Row key={d.id} title={d.name} sub={`${d.lines.length} ${d.lines.length === 1 ? "material" : "materials"}`} onPress={() => router.push(`/bom/${d.id}` as Href)} next />)}</> : null}
        <Field label="Name" value={f.name} onChangeText={(name) => setF({ ...f, name })} maxLength={120} autoCapitalize="words" />
        <View style={{ flexDirection: "row", gap: 10 }}>
          <View style={{ flex: 1 }}><Field label="One batch makes" value={f.outputQty} onChangeText={(outputQty) => setF({ ...f, outputQty })} keyboardType="decimal-pad" /></View>
          <View style={{ flex: 1 }}><Field label="Unit" value={f.unit} onChangeText={(unit) => setF({ ...f, unit })} maxLength={12} /></View>
        </View>
      </Card>
      <Card title="Where is it made?">
        <Chips value={makeBy} onChange={setMakeBy} items={[{ value: "inhouse", label: "In steps, here or outside" }, { value: "jobwork", label: "All by one outside party" }]} />
        {outside ? <>
          <PartyDropdown kind="vendor" label="Usual party (optional)" value={party} onChange={setParty} />
          <Field label="Work" value={f.workType} onChangeText={(workType) => setF({ ...f, workType })} maxLength={60} placeholder="Stitching" autoCapitalize="words" />
          <Chips value={WORK_TYPES.includes(f.workType) ? f.workType : ""} onChange={(workType) => setF({ ...f, workType })} items={WORK_TYPES.map((w) => ({ value: w, label: w }))} />
        </> : null}
      </Card>
      {outside ? null : <Card title="Steps" sub="The work in order. For each step choose your own people or an outside party (job work)."><StepsEditor steps={steps} onSteps={setSteps} lines={lines} onLines={setLines} /></Card>}
      <Card title="Materials" sub={`What goes into one batch of ${f.outputQty || "0"} ${f.unit}. Link each to a stock item so it is counted.`}><LinesEditor lines={lines} onLines={setLines} steps={outside ? [] : steps} rates />{cost > 0 ? <View style={{ gap: 6, borderTopWidth: 1, borderTopColor: t.line, paddingTop: 10 }}><KV k="Cost of one batch" v={rupees(cost)} />{num(f.outputQty) > 0 ? <KV k={`Cost of one ${f.unit || "piece"}`} v={rupees(cost / num(f.outputQty))} /> : null}</View> : null}</Card>
      <Field label="Note (optional)" value={f.note} onChangeText={(note) => setF({ ...f, note })} maxLength={300} autoCapitalize="sentences" />
      {err ? <Note bad>{err}</Note> : null}
      <Button label={row ? "Save changes" : "Save bill of materials"} onPress={() => void save()} busy={busy} />
    </>
  );
}
