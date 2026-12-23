"use client";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import type { BomRow } from "@dhagabook/shared";
import { Btn, Card, Chip, Empty, Input, PageHead, Sel, TabsBar, Tbl, ListSkel, ListToolbar } from "../../components/ds";
import { PartyPicker } from "../../components/party-picker";
import { production } from "../../lib/ext-api";
import { useSession } from "../session";
import { CheckAll, CheckRow, Err, ExportPrint, Modal, ReasonDialog, RowMenu, VariantPick, OpenName, Suggest, openOnClick, errMsg, exportRows, rs, useLoad, useSelection } from "../_ext/ui";

type Tab = "active" | "inactive" | "all";
type Line = { component: string; qty: string; unit: string; rate: string; variantId: string; label: string };

export default function Bom() {
  const s = useSession();
  const { data, error, reload } = useLoad(() => production.boms(s.team.id), [s.team.id]);
  const [tab, setTab] = useState<Tab>("active"), [q, setQ] = useState("");
  const { sel, toggle, all } = useSelection();
  const router = useRouter();
  const [edit, setEdit] = useState<BomRow | "new" | null>(null), [drop, setDrop] = useState<BomRow | null>(null);
  /** Coming from Production for a product that has no bill yet: the form opens for that product, and saving goes back to make the order. */
  const [seed, setSeed] = useState<{ id: string; label: string; back: boolean } | null>(null);
  useEffect(() => { const q = new URLSearchParams(window.location.search), id = q.get("new"); if (id && s.can("production", "create")) { setSeed({ id, label: q.get("label") ?? "", back: q.get("back") === "1" }); setEdit("new"); window.history.replaceState(null, "", "/app/bom"); } }, [s]);
  const shown = useMemo(() => (data ?? []).filter((r) => (tab === "all" || (tab === "active") === r.active) && (!q || r.name.toLowerCase().includes(q.toLowerCase()))), [data, tab, q]);
  return (
    <>
      <PageHead title="Bill of materials" sub="What goes into one batch of a finished item" primary={{ label: "New bill of materials", onClick: () => setEdit("new"), hidden: !s.can("production", "create") }} />
      <Err>{error}</Err>
      <TabsBar items={[{ id: "active", label: "Active" }, { id: "inactive", label: "Inactive" }, { id: "all", label: "All" }]} value={tab} onChange={(v) => setTab(v as Tab)} />
      <ListToolbar search={{ value: q, onChange: setQ, placeholder: "Search item" }} active={0}
        actions={<ExportPrint onExport={() => exportRows("bom.csv", ["Item", "Makes", "Unit", "Components", "Cost per batch"], shown.map((r) => [r.name, r.outputQty, r.unit, r.lines.length, r.cost]))} />} />
      {!data && !error ? <ListSkel cols={[4,24,10,24,14,10]} /> : shown.length === 0 ? <Card><Empty>No bill of materials here yet.</Empty></Card> : (
        <Tbl cards min={760} head={[{ label: <CheckAll ids={shown.map((r) => r.id)} sel={sel} all={all} />, w: 44 }, { label: "Item" }, { label: "Makes", right: true }, { label: "Components" }, { label: "Cost per batch", right: true }, { label: "Status" }, { label: <span className="sr">Actions</span>, w: 56 }]}>
          {shown.map((r) => (
            <tr key={r.id} className={`clk${sel.has(r.id) ? " sel" : ""}`} onClick={openOnClick(s.can("production", "edit") ? () => setEdit(r) : null)}>
              <td><CheckRow id={r.id} sel={sel} toggle={toggle} /></td><td className="b"><OpenName open={s.can("production", "edit") ? () => setEdit(r) : null}>{r.name}</OpenName></td><td className="r">{r.outputQty} {r.unit}</td>
              <td>{r.lines.length === 0 ? "None" : r.lines.slice(0, 3).map((l) => l.component).join(", ") + (r.lines.length > 3 ? ` +${r.lines.length - 3}` : "")}</td>
              <td className="r">{rs(r.cost)}</td><td><Chip tone={r.active ? "green" : "grey"}>{r.active ? "Active" : "Inactive"}</Chip>{r.makeBy === "jobwork" && <Chip tone="purple">Job work{r.jobParty ? `: ${r.jobParty}` : ""}</Chip>}</td>
              <td className="r">{s.can("production", "edit") && <RowMenu items={[{ label: "Edit", onClick: () => setEdit(r) }, ...(r.active && r.outputVariantId && s.can("production", "create") ? [r.makeBy === "jobwork" ? { label: "Start job work", onClick: () => router.push(`/app/job-work/new?variant=${r.outputVariantId}&label=${encodeURIComponent(r.name)}&bom=${r.id}`) } : { label: "Start production", onClick: () => router.push(`/app/production-plan/new?variant=${r.outputVariantId}&label=${encodeURIComponent(r.name)}`) }] : []), { label: r.active ? "Make inactive" : "Make active", onClick: () => void production.setBom(s.team.id, r.id, { active: !r.active }).then(reload) }, ...(s.can("production", "delete") ? [{ label: "Delete", danger: true, onClick: () => setDrop(r) }] : [])]} />}</td>
            </tr>
          ))}
        </Tbl>
      )}
      {drop && <ReasonDialog title={`Delete ${drop.name}`} action="Delete" text="The bill of materials is removed. If a production plan uses it, make it inactive instead." onClose={() => setDrop(null)} onConfirm={async (reason) => { await production.deleteBom(s.team.id, drop.id, reason); setDrop(null); void reload(); }} />}
      {edit && <BomForm row={edit === "new" ? undefined : edit} seed={edit === "new" && seed ? seed : undefined} others={data ?? []} onSwitch={(b) => setEdit(b)} onClose={() => { setEdit(null); setSeed(null); }} onSaved={(b) => { const back = seed?.back; setEdit(null); setSeed(null); if (back) router.push(`/app/${b.jobwork ? "job-work" : "production-plan"}/new?variant=${b.variantId}&label=${encodeURIComponent(b.label)}`); else void reload(); }} />}
    </>
  );
}

function BomForm({ row, seed, others, onSwitch, onClose, onSaved }: { row?: BomRow; seed?: { id: string; label: string }; others: BomRow[]; onSwitch: (b: BomRow) => void; onClose: () => void; onSaved: (b: { variantId: string; label: string; jobwork: boolean }) => void }) {
  const s = useSession();
  const [f, setF] = useState({ name: row?.name ?? seed?.label ?? "", outputQty: String(row?.outputQty ?? 1), unit: row?.unit ?? "pcs", note: row?.note ?? "", workType: row?.workType ?? "" });
  const [steps, setSteps] = useState<{ name: string; workCenterId: string; minutes: string }[]>((row?.operations ?? []).map((o) => ({ name: o.name, workCenterId: o.workCenterId ?? "", minutes: String(o.minutes || "") })));
  const centers = useLoad(() => production.workCenters(s.team.id), [s.team.id]);
  const [makeBy, setMakeBy] = useState<"inhouse" | "jobwork">(row?.makeBy ?? "inhouse"), [party, setParty] = useState({ id: row?.jobPartyId ?? "", name: row?.jobParty ?? "" });
  const [lines, setLines] = useState<Line[]>(row?.lines.map((l) => ({ component: l.component, qty: String(l.qty), unit: l.unit, rate: String(l.rate), variantId: l.variantId ?? "", label: "" })) ?? [{ component: "", qty: "", unit: "m", rate: "", variantId: "", label: "" }]);
  const [out, setOut] = useState({ id: row?.outputVariantId ?? seed?.id ?? "", label: seed?.label ?? "" });
  const [err, setErr] = useState<string>(), [busy, setBusy] = useState(false);
  const set = (i: number, k: keyof Line, v: string) => setLines(lines.map((l, j) => (j === i ? { ...l, [k]: v } : l)));
  const link = (i: number, id: string, label: string) => setLines(lines.map((l, j) => (j === i ? { ...l, variantId: id, label, component: l.component || label } : l)));
  const save = async () => {
    if (!out.id) return setErr("Choose the finished product first. A bill of materials is always made for one product.");
    setBusy(true); setErr(undefined);
    const b = { name: f.name, outputQty: Number(f.outputQty), unit: f.unit, note: f.note, lines: lines.filter((l) => l.component.trim()).map((l) => ({ component: l.component, qty: Number(l.qty), unit: l.unit, rate: Number(l.rate) || 0, variantId: l.variantId || null })), outputVariantId: out.id || null, makeBy, jobPartyId: makeBy === "jobwork" ? party.id || null : null, workType: makeBy === "jobwork" ? f.workType : "", operations: makeBy === "jobwork" ? [] : steps.filter((x) => x.name.trim()).map((x) => ({ name: x.name.trim(), workCenterId: x.workCenterId || null, minutes: Number(x.minutes) || 0 })) };
    try { if (row) await production.setBom(s.team.id, row.id, b); else await production.addBom(s.team.id, b); onSaved({ variantId: out.id, label: out.label || f.name, jobwork: makeBy === "jobwork" }); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <Modal wide title={row ? `Edit ${row.name}` : "New bill of materials"} onClose={onClose} footer={<>{err && <span className="err" role="alert" style={{ marginRight: "auto", textAlign: "left" }}>{err}</span>}<Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn busy={busy} onClick={() => void save()}>Save</Btn></>}>
      <VariantPick tid={s.team.id} label="Finished product (the product this makes)" required value={out.id} current={out.label || f.name || "Linked item"} onChange={(id, label) => { setOut({ id, label }); setF((x) => ({ ...x, name: !x.name || x.name === out.label ? label || x.name : x.name })); }} />
      <Suggest label="This product already has a bill of materials, open it instead:" options={others.filter((o) => !!out.id && o.outputVariantId === out.id && o.id !== row?.id).map((o) => ({ text: o.name, onUse: () => onSwitch(o) }))} />
      <div className="fgrid c3">
        <Input label="Item name" value={f.name} maxLength={120} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <Input label="Makes" type="number" min={0} step="0.01" value={f.outputQty} onChange={(e) => setF({ ...f, outputQty: e.target.value })} />
        <Input label="Unit" value={f.unit} maxLength={12} onChange={(e) => setF({ ...f, unit: e.target.value })} />
      </div>
      <div className="fgrid c3">
        <Sel label="Who makes it?" value={makeBy} onChange={(e) => setMakeBy(e.target.value as "inhouse" | "jobwork")}><option value="inhouse">In my own place (production)</option><option value="jobwork">Outside party (job work)</option></Sel>
        {makeBy === "jobwork" && <PartyPicker label="Usual party (optional)" kind="vendor" value={party.name} onPick={(p) => setParty({ id: p.id, name: p.name })} />}
        {makeBy === "jobwork" && <Input label="Work" list="bom-work" value={f.workType} maxLength={60} placeholder="Stitching" onChange={(e) => setF({ ...f, workType: e.target.value })} />}
      </div>
      <datalist id="bom-work">{["Dyeing", "Block print", "Screen print", "Embroidery", "Washing", "Stitching"].map((w) => <option key={w} value={w} />)}</datalist>
      <p className="sub" style={{ margin: 0 }}>{makeBy === "jobwork" ? "These materials are sent to the party. Use Start job work to send them, and the finished item comes into stock when it is received." : "These materials are used up when you make it in your own place, with a production order."}</p>
      <strong style={{ fontSize: 14 }}>Components</strong>
      <p className="sub" style={{ margin: 0 }}>Link each component to a stock item: it is then used up from stock when a plan using this bill is marked Done. {lines.filter((l) => l.component.trim()).length > 0 && `${lines.filter((l) => l.component.trim() && l.variantId).length} of ${lines.filter((l) => l.component.trim()).length} linked.`}</p>
      {/* Each component is a card: the name takes the full width, qty, unit and rate sit beneath it (no side-by-side squeeze on a phone). */}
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
          <VariantPick tid={s.team.id} label="Stock item" value={l.variantId} current={l.label || l.component} onChange={(id, label) => link(i, id, label)} />
        </div>
      ))}
      <div><Btn kind="soft" icon="plus" onClick={() => setLines([...lines, { component: "", qty: "", unit: "m", rate: "", variantId: "", label: "" }])}>Add component</Btn></div>
      {makeBy === "inhouse" && (
        <>
          <strong style={{ fontSize: 14 }}>Steps (who does what)</strong>
          <p className="sub" style={{ margin: 0 }}>Optional. List the steps in order, for example Cutting, then Stitching. Each step goes to its section, and the people there see only their own orders on the Shop floor.</p>
          {steps.map((x, i) => (
            <div key={i} style={{ border: "1px solid var(--line)", borderRadius: 10, padding: 10, display: "grid", gap: 8 }}>
              <div style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
                <div style={{ flex: 1, minWidth: 0 }}><Input label={`Step ${i + 1}`} list="bom-steps" value={x.name} placeholder="Cutting" onChange={(e) => setSteps(steps.map((y, j) => (j === i ? { ...y, name: e.target.value } : y)))} /></div>
                <button type="button" className="iconbtn" aria-label={`Remove step ${i + 1}`} onClick={() => setSteps(steps.filter((_, j) => j !== i))}>×</button>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 8 }}>
                <Sel label="Work center" value={x.workCenterId} onChange={(e) => setSteps(steps.map((y, j) => (j === i ? { ...y, workCenterId: e.target.value } : y)))}><option value="">Choose</option>{(centers.data ?? []).filter((c) => !c.archived || c.id === x.workCenterId).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Sel>
                <Input label="Minutes (a guide)" type="number" min={0} step="1" inputMode="decimal" value={x.minutes} onChange={(e) => setSteps(steps.map((y, j) => (j === i ? { ...y, minutes: e.target.value } : y)))} />
              </div>
            </div>
          ))}
          <datalist id="bom-steps">{["Cutting", "Stitching", "Dyeing", "Printing", "Embroidery", "Washing", "Finishing and packing"].map((w) => <option key={w} value={w} />)}</datalist>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}><Btn kind="soft" icon="plus" onClick={() => setSteps([...steps, { name: "", workCenterId: "", minutes: "" }])}>Add a step</Btn>{centers.data && centers.data.length === 0 && <span className="sub">No work centers yet. <a className="lnk" href="/app/work-centers">Add them first</a>.</span>}</div>
        </>
      )}
      <Input label="Note" value={f.note} maxLength={300} onChange={(e) => setF({ ...f, note: e.target.value })} />
      <Err>{err}</Err>
    </Modal>
  );
}
