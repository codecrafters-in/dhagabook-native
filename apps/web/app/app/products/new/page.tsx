"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { MasterItem } from "@dhagabook/shared";
import { catalog, settings } from "../../../lib/api";
import { Button, ErrorText, Field, Select } from "../../../components/ui";
import { useSubmit } from "../../../components/use-form";
import { useSession } from "../../session";

function Chips({ label, items, picked, onChange }: { label: string; items: MasterItem[]; picked: string[]; onChange: (v: string[]) => void }) {
  return (
    <fieldset style={{ border: 0, padding: 0, margin: "0 0 14px" }}>
      <legend style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>{label}</legend>
      <div className="chips">{items.map((i) => <button key={i.id} type="button" className="chip" aria-pressed={picked.includes(i.id)} onClick={() => onChange(picked.includes(i.id) ? picked.filter((x) => x !== i.id) : [...picked, i.id])}>{i.name}</button>)}</div>
    </fieldset>
  );
}

export default function NewProduct() {
  const s = useSession();
  const r = useRouter();
  const [m, setM] = useState<Record<string, MasterItem[]>>({});
  const [f, setF] = useState({ designNo: "", name: "", categoryId: "", taxRateId: "", unitId: "", hsn: "", mrp: "", cost: "" });
  const [sizeIds, setSizeIds] = useState<string[]>([]), [colourIds, setColourIds] = useState<string[]>([]);
  useEffect(() => { void Promise.all((["sizes", "colours", "categories", "taxes", "units"] as const).map(async (k) => [k, await settings.masters(s.team.id, k)] as const)).then((e) => setM(Object.fromEntries(e))); }, [s.team.id]);
  const save = useSubmit(async () => {
    const p = await catalog.create(s.team.id, { designNo: f.designNo, name: f.name, categoryId: f.categoryId || null, taxRateId: f.taxRateId || null, unitId: f.unitId || null, hsn: f.hsn, mrp: Number(f.mrp) || 0, cost: Number(f.cost) || 0, sizeIds, colourIds });
    r.push(`/app/products/${p.id}`);
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const opts = (k: string) => (m[k] ?? []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>);
  const count = sizeIds.length * Math.max(1, colourIds.length);
  return (
    <>
      <div className="page-h"><h1>New design</h1></div>
      <form className="card" onSubmit={save.submit}>
        <div className="grid c2">
          <Field label="Design number" required maxLength={40} value={f.designNo} onChange={set("designNo")} />
          <Field label="Name" required maxLength={120} value={f.name} onChange={set("name")} />
          <Select label="Category" value={f.categoryId} onChange={set("categoryId")}><option value="">None</option>{opts("categories")}</Select>
          <Field label="HSN" inputMode="numeric" maxLength={8} value={f.hsn} onChange={set("hsn")} />
          <Select label="Tax" value={f.taxRateId} onChange={set("taxRateId")}><option value="">None</option>{opts("taxes")}</Select>
          <Select label="Unit" value={f.unitId} onChange={set("unitId")}><option value="">None</option>{opts("units")}</Select>
          <Field label="MRP" type="number" min={0} step="0.01" value={f.mrp} onChange={set("mrp")} />
          <Field label="Cost" type="number" min={0} step="0.01" value={f.cost} onChange={set("cost")} />
        </div>
        <Chips label="Sizes" items={m.sizes ?? []} picked={sizeIds} onChange={setSizeIds} />
        <Chips label="Colours (optional)" items={m.colours ?? []} picked={colourIds} onChange={setColourIds} />
        <p className="muted">{sizeIds.length ? `This creates ${count} variant${count === 1 ? "" : "s"} (${sizeIds.length} size${sizeIds.length === 1 ? "" : "s"} × ${Math.max(1, colourIds.length)} colour${colourIds.length > 1 ? "s" : ""}), each with its own SKU and barcode.` : "Pick at least one size."}</p>
        <ErrorText>{save.error}</ErrorText>
        <Button busy={save.busy} type="submit" disabled={!sizeIds.length}>Create design</Button>
      </form>
    </>
  );
}
