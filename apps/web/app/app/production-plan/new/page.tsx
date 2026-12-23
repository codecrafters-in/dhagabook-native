"use client";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Btn, Card, Chip, Empty, Input, PageHead, Sel, Tbl } from "../../../components/ds";
import { production } from "../../../lib/ext-api";
import { stock } from "../../../lib/api";
import { useSession } from "../../session";
import { Err, VariantPick, errMsg, useGodowns, useLoad } from "../../_ext/ui";

/** New production, as a page like a new quotation: what to make on the left, the materials it needs on the right. */
export default function NewProduction() {
  const s = useSession(), router = useRouter();
  const boms = useLoad(() => production.boms(s.team.id), [s.team.id]), centers = useLoad(() => production.workCenters(s.team.id), [s.team.id]), godowns = useGodowns(s.team.id);
  const [out, setOut] = useState({ id: "", label: "" });
  const [bomId, setBomId] = useState(""), [qty, setQty] = useState(""), [due, setDue] = useState(""), [godown, setGodown] = useState(""), [note, setNote] = useState("");
  const [err, setErr] = useState<string>(), [busy, setBusy] = useState(false), [have, setHave] = useState<Record<string, number>>({});
  // Arriving from "Suggested to make" or a bill of materials: the product (and how many) are filled in.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search), id = q.get("variant");
    if (id) setOut({ id, label: q.get("label") ?? "" });
    if (q.get("bom")) setBomId(q.get("bom")!);
    if (q.get("qty")) setQty(q.get("qty")!);
  }, []);
  const active = (boms.data ?? []).filter((b) => b.active || b.id === bomId);
  const forVariant = active.filter((b) => !!out.id && b.outputVariantId === out.id), mine = forVariant.filter((b) => b.makeBy !== "jobwork"), byJob = forVariant.filter((b) => b.makeBy === "jobwork");
  const chosen = active.find((b) => b.id === bomId);
  const noBom = !!out.id && !!boms.data && forVariant.length === 0, jobOnly = !!out.id && mine.length === 0 && byJob.length > 0;
  useEffect(() => { if (out.id && !bomId && mine.length === 1) { setBomId(mine[0]!.id); setQty((q) => q || String(mine[0]!.outputQty)); } }, [out.id, bomId, mine.length]);
  const pick = (id: string, label: string) => {
    setOut({ id, label });
    const m = active.filter((b) => !!id && b.outputVariantId === id);
    if (m.length === 1) { setBomId(m[0]!.id); setQty((q) => q || String(m[0]!.outputQty)); } else if (!m.some((b) => b.id === bomId)) setBomId("");
  };
  // What is in stock of each material, to show Ready or Short before the order is made.
  useEffect(() => {
    const ids = (chosen?.lines ?? []).map((l) => l.variantId).filter((v): v is string => !!v);
    let live = true;
    void Promise.all(ids.map((v) => stock.variants(s.team.id, "", godown || undefined, undefined, v).then((r) => [v, r[0]?.qty ?? 0] as const, () => [v, 0] as const))).then((r) => { if (live) setHave(Object.fromEntries(r)); });
    return () => { live = false; };
  }, [chosen?.id, godown, s.team.id]);
  const n = Number(qty) > 0 ? Number(qty) : 0;
  const rows = useMemo(() => (chosen?.lines ?? []).map((l) => { const need = Math.round(((n * l.qty) / (chosen!.outputQty || 1)) * 1000) / 1000, h = l.variantId ? have[l.variantId] : undefined; return { name: l.component, unit: l.unit, need, have: h, short: h !== undefined && need > h }; }), [chosen, n, have]);
  const shortN = rows.filter((r) => r.short).length;
  const save = async () => {
    if (!out.id) return setErr("Choose the product to make.");
    if (!bomId) return setErr("This product has no bill of materials yet. Make it first, so the materials are counted.");
    if (!(n > 0)) return setErr("Enter how many to make.");
    setBusy(true); setErr(undefined);
    try { const r = await production.addPlan(s.team.id, { item: out.label || chosen?.name || "", bomId, qty: n, dueDate: due || null, note, godownId: godown || null, outputVariantId: out.id }) as { id: string }; router.push(`/app/production-plan/${r.id}`); } catch (e) { setErr(errMsg(e)); setBusy(false); }
  };
  if (!s.can("production", "create")) return <><PageHead title="New production" crumbs={[{ href: "/app/production-plan", label: "Production" }, { label: "New" }]} /><Card><Empty>You cannot make production orders.</Empty></Card></>;
  return (
    <>
      <PageHead title="New production" crumbs={[{ href: "/app/production-plan", label: "Production" }, { label: "New" }]}>
        <Btn busy={busy} disabled={noBom || jobOnly} onClick={() => void save()}>Create</Btn>
      </PageHead>
      <Err>{err}</Err>
      <div className="sl-form">
        <div className="col">
          <Card title="What to make">
            <div className="stack" style={{ gap: 12 }}>
              <VariantPick tid={s.team.id} label="Product to make" value={out.id} current={out.label} required onChange={pick} />
              {mine.length > 1 && <Sel label="Which bill of materials?" value={bomId} onChange={(e) => { setBomId(e.target.value); const b = active.find((x) => x.id === e.target.value); if (b) setQty((q) => q || String(b.outputQty)); }}><option value="">Choose</option>{mine.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Sel>}
              {mine.length === 1 && chosen && <p className="sub" style={{ margin: 0 }}>Materials from <b>{chosen.name}</b> (makes {chosen.outputQty} {chosen.unit}).</p>}
              {jobOnly && (
                <div className="warnbox" role="note" style={{ display: "grid", gap: 8 }}>
                  <span><b>{out.label}</b> is made by an outside party{byJob[0]?.jobParty ? ` (${byJob[0].jobParty})` : ""}, so it is sent for job work, not made here.</span>
                  <span><Btn onClick={() => router.push(`/app/job-work/new?variant=${out.id}&label=${encodeURIComponent(out.label)}&bom=${byJob[0]!.id}`)}>Send for job work</Btn></span>
                </div>
              )}
              {noBom && (
                <div className="warnbox" role="note" style={{ display: "grid", gap: 8 }}>
                  <span><b>{out.label}</b> has no bill of materials yet. Say what goes into it first, then come back to make the order.</span>
                  <span><Btn onClick={() => router.push(`/app/bom?new=${out.id}&label=${encodeURIComponent(out.label)}&back=1`)}>Make its bill of materials</Btn></span>
                </div>
              )}
            </div>
          </Card>
          <Card title="Details">
            <div className="fgrid">
              <Input label={`How many${chosen ? ` (${chosen.unit})` : ""}`} type="number" min={0} step="0.01" value={qty} onChange={(e) => setQty(e.target.value)} />
              <Input label="Needed by (optional)" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
              {godowns.length > 1 && <Sel label="Make in godown" value={godown} onChange={(e) => setGodown(e.target.value)}><option value="">Usual godown</option>{godowns.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</Sel>}
              <Input label="Note (optional)" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
            </div>
          </Card>
        </div>
        <div className="sl-side">
          <Card title="Materials needed" sub={chosen ? (n ? `For ${n} ${chosen.unit}` : "Enter how many to see the amounts") : "Choose a product first"}>
            {rows.length === 0 ? <Empty>{chosen ? "This bill of materials has no components." : "The materials come from the product's bill of materials."}</Empty> : (
              <Tbl cards compact={{ t: "Material", a: "Needed", p: "Stock" }} min={0} head={[{ label: "Material" }, { label: "Needed", right: true }, { label: "" }]}>
                {rows.map((r, i) => <tr key={i}><td className="b">{r.name}{r.have !== undefined && <span className="sub" style={{ display: "block" }}>In stock {r.have} {r.unit}</span>}</td><td className="r">{r.need} {r.unit}</td><td>{r.have === undefined ? <Chip tone="grey">Not counted</Chip> : r.short ? <Chip tone="red">Short</Chip> : <Chip tone="green">Ready</Chip>}</td></tr>)}
              </Tbl>
            )}
            {shortN > 0 && <p className="warnbox" role="note" style={{ marginTop: 10 }}>{shortN} material{shortN > 1 ? "s are" : " is"} short. You can still create the order, and buy it before you start.</p>}
          </Card>
          {(chosen?.operations?.length ?? 0) > 0 && <Card title="Steps"><div className="sl-rows">{chosen!.operations.map((o, i) => <span key={i}>{i + 1}. {o.name}{o.workCenterId ? ` · ${(centers.data ?? []).find((c) => c.id === o.workCenterId)?.name ?? ""}` : ""}</span>)}<span className="sub">Each step shows on the Shop floor of its section.</span></div></Card>}
          <Card title="After you create"><div className="sl-rows"><span>The order is saved as Planned</span><span>Start making takes the materials out of stock</span><span>Mark done adds the finished product to stock</span></div></Card>
        </div>
      </div>
    </>
  );
}
