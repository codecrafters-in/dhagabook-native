import { useEffect, useState } from "react";
import { router, useLocalSearchParams, type Href } from "expo-router";
import { PLAN_STATUSES, type BomRow, type PlanRow } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { friendlyError } from "../../lib/errors";
import { useLoad } from "../../lib/hooks";
import { num, PLAN_LABEL } from "../../lib/prod-logic";
import { GodownSelect, VariantSelect } from "../../lib/prod-ui";
import { DateField, Select } from "../../lib/ui-forms";
import { Async, Button, Card, Field, Note, Screen } from "../../lib/ui";

/** New production plan, or edit one (?id=). A suggestion opens it filled in (?bomId&variantId&item&qty). */
export default function PlanForm() {
  const p = useLocalSearchParams<{ id?: string; bomId?: string; variantId?: string; item?: string; qty?: string }>();
  const load = useLoad(async () => ({ boms: await api.get<BomRow[]>("/boms"), rows: p.id ? await api.get<PlanRow[]>("/production-plans") : [] as PlanRow[] }), [p.id]);
  return (
    <Screen title={p.id ? "Edit plan" : "New production plan"} back={p.id ? `/production/${p.id}` : "/production"}>
      <Async load={load}>{({ boms, rows }) => <Form boms={boms} row={rows.find((r) => r.id === p.id)} seed={p} />}</Async>
    </Screen>
  );
}

function Form({ boms, row, seed }: { boms: BomRow[]; row?: PlanRow; seed: { bomId?: string; variantId?: string; item?: string; qty?: string } }) {
  const [out, setOut] = useState({ id: row?.outputVariantId ?? seed.variantId ?? "", label: seed.item ?? row?.item ?? "" });
  const [godown, setGodown] = useState(row?.godownId ?? "");
  const [f, setF] = useState({ item: row?.item ?? seed.item ?? "", bomId: row?.bomId ?? seed.bomId ?? "", qty: String(row?.qty ?? seed.qty ?? ""), startDate: row?.startDate ?? "", dueDate: row?.dueDate ?? "", status: row?.status ?? "planned", note: row?.note ?? "" });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { setErr(""); }, [f.item, f.qty]);
  const forThis = boms.filter((b) => b.active && !!out.id && b.outputVariantId === out.id);
  function pick(id: string, label: string) {
    setOut({ id, label });
    const mine = boms.filter((b) => b.active && !!id && b.outputVariantId === id);
    setF((x) => ({ ...x, item: !x.item || x.item === out.label ? label || x.item : x.item, ...(mine.length === 1 && !x.bomId ? { bomId: mine[0]!.id, qty: x.qty || String(mine[0]!.outputQty) } : {}) }));
  }
  function useBom(id: string) {
    const b = boms.find((x) => x.id === id);
    if (b?.outputVariantId && !out.id) setOut({ id: b.outputVariantId, label: b.name });
    setF((x) => ({ ...x, bomId: id, item: x.item || b?.name || "", qty: x.qty || (b ? String(b.outputQty) : "") }));
  }
  async function save() {
    if (!f.item.trim()) return setErr("Enter the item name.");
    if (num(f.qty) <= 0) return setErr("Enter the quantity.");
    setBusy(true); setErr("");
    const body = { item: f.item.trim(), bomId: f.bomId || null, qty: num(f.qty), startDate: f.startDate || null, dueDate: f.dueDate || null, ...(row ? { status: f.status } : {}), note: f.note, godownId: godown || null, outputVariantId: out.id || null };
    try {
      const r = row ? await api.patch<PlanRow>(`/production-plans/${row.id}`, body) : await api.post<PlanRow>("/production-plans", body);
      router.replace(`/production/${r.id}` as Href);
    } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); }
  }
  return (
    <>
      <Card title="What to make">
        <VariantSelect label="Product to make" value={out.id} current={out.label || f.item} onChange={pick} />
        <Field label="Item name" value={f.item} onChangeText={(v) => setF({ ...f, item: v })} maxLength={120} autoCapitalize="words" />
        <Note>{out.id ? "Linked to your product: stock is added when the plan is Done." : "Not linked to a product, so stock will not move."}</Note>
        <Select label="Bill of materials" value={f.bomId} onChange={(v) => v ? useBom(v) : setF({ ...f, bomId: "" })} allowEmpty emptyLabel="None" placeholder="None"
          options={boms.filter((b) => b.active || b.id === f.bomId).map((b) => ({ value: b.id, label: b.name, sub: b.outputVariantId && b.outputVariantId === out.id ? "This product" : undefined }))} />
        {forThis.filter((b) => b.id !== f.bomId).length > 0 ? <Note>Bill of materials for this product: {forThis.filter((b) => b.id !== f.bomId).map((b) => b.name).join(", ")}</Note> : null}
        <Field label="Quantity" value={f.qty} onChangeText={(v) => setF({ ...f, qty: v })} keyboardType="decimal-pad" />
      </Card>
      {row ? <Card title="Status"><Select label="Status" value={f.status} onChange={(v) => v && setF({ ...f, status: v as PlanRow["status"] })} options={PLAN_STATUSES.map((s) => ({ value: s, label: PLAN_LABEL[s] }))} /></Card> : null}
      <Card title="When">
        <DateField label="Start" value={f.startDate} onChange={(v) => setF({ ...f, startDate: v })} optional />
        <DateField label="Due" value={f.dueDate} onChange={(v) => setF({ ...f, dueDate: v })} optional quick={[7, 15, 30]} />
      </Card>
      <Card title="More">
        <GodownSelect label="Stock godown" value={godown} onChange={setGodown} />
        <Field label="Note" value={f.note} onChangeText={(v) => setF({ ...f, note: v })} maxLength={300} autoCapitalize="sentences" />
        <Note>When a plan is marked Done, the components of its bill of materials that are linked to stock are used up and the finished item is added. Reopening or cancelling puts it all back.{row?.stockPosted ? " Stock for this plan is posted: reopen it before changing the quantity, bill of materials or godown." : ""}</Note>
      </Card>
      {err ? <Note bad>{err}</Note> : null}
      <Button label={row ? "Save changes" : "Save plan"} onPress={() => void save()} busy={busy} />
    </>
  );
}
