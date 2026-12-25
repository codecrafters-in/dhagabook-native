"use client";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Btn, Card, Chip, Empty, Input, PageHead, Sel, Tbl } from "../../../components/ds";
import { PartyPicker } from "../../../components/party-picker";
import { production } from "../../../lib/ext-api";
import { stock } from "../../../lib/api";
import { useSession } from "../../session";
import { Err, VariantPick, errMsg, useGodowns, useLoad } from "../../_ext/ui";
import { WORK } from "../forms";

/** Send for job work, as a page like New production: what comes back, the materials that go out (from its bill of materials), then who does it. */
export default function NewJobWork() {
  const s = useSession(), router = useRouter();
  const boms = useLoad(() => production.boms(s.team.id), [s.team.id]), godowns = useGodowns(s.team.id), history = useLoad(() => production.jobWorks(s.team.id), [s.team.id]);
  const [out, setOut] = useState({ id: "", label: "" }), [bomId, setBomId] = useState(""), [qty, setQty] = useState("");
  const [mat, setMat] = useState({ id: "", label: "", unit: "m" }), [sent, setSent] = useState("");
  const [partyName, setPartyName] = useState(""), [f, setF] = useState({ partyId: "", workType: "Dyeing", dueDate: "", vehicleNo: "", note: "" }), [godown, setGodown] = useState("");
  const [err, setErr] = useState<string>(), [busy, setBusy] = useState(false), [have, setHave] = useState<Record<string, number>>({});
  const active = (boms.data ?? []).filter((b) => b.active);
  const mine = active.filter((b) => !!out.id && b.outputVariantId === out.id).sort((a, b) => Number(b.makeBy === "jobwork") - Number(a.makeBy === "jobwork"));
  const chosen = active.find((b) => b.id === bomId);
  // Arriving from a bill of materials (Start job work) or from Production: the product, and the bill, are filled in.
  useEffect(() => { const q = new URLSearchParams(window.location.search); if (q.get("variant")) setOut({ id: q.get("variant")!, label: q.get("label") ?? "" }); if (q.get("bom")) setBomId(q.get("bom")!); }, []);
  const useBom = (b: (typeof active)[number]) => { setBomId(b.id); setQty((q) => q || String(b.outputQty)); if (b.makeBy === "jobwork") { if (b.jobPartyId) { setF((x) => ({ ...x, partyId: b.jobPartyId! })); setPartyName(b.jobParty); } if (b.workType) setF((x) => ({ ...x, workType: b.workType })); } };
  useEffect(() => { if (out.id && !bomId && mine.length === 1) useBom(mine[0]!); }, [out.id, bomId, mine.length]);
  const pickOut = (id: string, label: string) => {
    setOut({ id, label }); setBomId(""); setMat({ id: "", label: "", unit: "m" });
    const m = active.filter((b) => !!id && b.outputVariantId === id);
    if (m.length === 1) useBom(m[0]!);
  };
  /** The last job with the same material says what it became and who did it. Only empty boxes are filled. */
  const pickMat = (id: string, label: string, unit?: string) => {
    setMat({ id, label, unit: unit || "m" });
    const last = (history.data ?? []).find((h) => !!id && h.materialVariantId === id && h.status !== "cancelled");
    if (!last) return;
    if (!out.id && last.outputVariantId && !active.some((b) => b.outputVariantId === last.outputVariantId)) setOut({ id: last.outputVariantId, label: last.outputLabel ?? "" });
    if (!f.partyId) { setPartyName(last.party); setF((x) => ({ ...x, partyId: last.partyId, workType: last.workType })); }
  };
  const n = Number(qty) > 0 ? Number(qty) : 0;
  const rows = useMemo(() => (chosen?.lines ?? []).map((l) => ({ name: l.component, unit: l.unit, variantId: l.variantId ?? null, need: Math.round(((n * l.qty) / (chosen!.outputQty || 1)) * 1000) / 1000 })), [chosen, n]);
  const linked = rows.filter((r) => r.variantId);
  // Every stock-linked material in the bill goes out on this job: the first is the main one, the rest ride along.
  useEffect(() => { if (!chosen) return; const first = linked[0]; if (first && first.variantId !== mat.id) setMat({ id: first.variantId!, label: first.name, unit: first.unit }); if (first) setSent(String(first.need)); }, [chosen?.id, n, linked.length]);
  useEffect(() => {
    const ids = linked.map((l) => l.variantId!);
    let live = true;
    void Promise.all(ids.map((v) => stock.variants(s.team.id, "", godown || undefined, undefined, v).then((r) => [v, r[0]?.qty ?? 0] as const, () => [v, 0] as const))).then((r) => { if (live) setHave(Object.fromEntries(r)); });
    return () => { live = false; };
  }, [chosen?.id, godown, s.team.id, linked.length]);
  const save = async () => {
    if (!f.partyId) return setErr("Choose who does the work.");
    if (!(Number(sent) > 0)) return setErr(chosen ? "Enter how many to get back." : "Enter how much material you send.");
    setBusy(true); setErr(undefined);
    try {
      const r = await production.addJobWork(s.team.id, { partyId: f.partyId, workType: f.workType, sentM: Number(sent), receivedM: 0, dueDate: f.dueDate || null, note: f.note, vehicleNo: f.vehicleNo.trim().toUpperCase(), materialVariantId: mat.id || null, extraMaterials: chosen ? linked.slice(1).filter((r) => r.need > 0).map((r) => ({ variantId: r.variantId!, qty: r.need })) : undefined, outputVariantId: out.id || null, godownId: mat.id ? godown || null : null }) as { id: string };
      router.push(`/app/job-work/${r.id}`);
    } catch (e) { setErr(errMsg(e)); setBusy(false); }
  };
  if (!s.can("production", "create")) return <><PageHead title="Send for job work" crumbs={[{ href: "/app/job-work", label: "Job work" }, { label: "New" }]} /><Card><Empty>You cannot send job work.</Empty></Card></>;
  const shortRows = rows.filter((r) => r.variantId && have[r.variantId] !== undefined && r.need > have[r.variantId]!), matShort = chosen ? shortRows.length > 0 : !!mat.id && have[mat.id] !== undefined && Number(sent) > have[mat.id]!;
  return (
    <>
      <PageHead title="Send for job work" crumbs={[{ href: "/app/job-work", label: "Job work" }, { label: "New" }]}><Btn busy={busy} onClick={() => void save()}>Send for job work</Btn></PageHead>
      <Err>{err}</Err>
      <div className="sl-form">
        <div className="col">
          <Card title="What comes back">
            <div className="stack" style={{ gap: 12 }}>
              <VariantPick tid={s.team.id} label="Finished item (what you get back)" value={out.id} current={out.label} onChange={pickOut} />
              {mine.length > 1 && <Sel label="Which bill of materials?" value={bomId} onChange={(e) => { const b = active.find((x) => x.id === e.target.value); if (b) useBom(b); else setBomId(""); }}><option value="">Choose</option>{mine.map((b) => <option key={b.id} value={b.id}>{b.name}{b.makeBy === "jobwork" ? " (job work)" : " (in my place)"}</option>)}</Sel>}
              {chosen && <Input label={`How many to get back (${chosen.unit})`} type="number" min={0} step="any" value={qty} onChange={(e) => setQty(e.target.value)} hint={`Materials from ${chosen.name} (makes ${chosen.outputQty} ${chosen.unit})`} />}
              {out.id && !chosen && boms.data && (
                <p className="sub" style={{ margin: 0 }}>{out.label} has no bill of materials, so say below what you send. To fill it in by itself next time, <button type="button" className="lnk" onClick={() => router.push(`/app/bom?new=${out.id}&label=${encodeURIComponent(out.label)}`)}>make its bill of materials</button>.</p>
              )}
            </div>
          </Card>
          <Card title="Materials you send">
            {chosen ? (
              rows.length === 0 ? <Empty>This bill of materials has no components.</Empty> : <>
                <Tbl cards compact={{ t: "Material", a: "Send", p: "Stock" }} min={0} head={[{ label: "Material" }, { label: "Send", right: true }, { label: "" }]}>
                  {rows.map((r, i) => { const h = r.variantId ? have[r.variantId] : undefined; return <tr key={i}><td className="b">{r.name}{h !== undefined && <span className="sub" style={{ display: "block" }}>In stock {h} {r.unit}</span>}</td><td className="r">{r.need} {r.unit}</td><td>{!r.variantId ? <Chip tone="grey">Not counted</Chip> : h === undefined ? "" : r.need > h ? <Chip tone="red">Short</Chip> : <Chip tone="green">Ready</Chip>}</td></tr>; })}
                </Tbl>
              </>
            ) : (
              <div className="fgrid">
                <VariantPick tid={s.team.id} label="Material sent" value={mat.id} current={mat.label} onChange={pickMat} />
                <Input label={`Quantity sent (${mat.unit})`} type="number" min={0} step="any" inputMode="decimal" value={sent} onChange={(e) => setSent(e.target.value)} />
              </div>
            )}
            {matShort && <p className="warnbox" role="note" style={{ marginTop: 10 }}>{chosen ? `Not enough ${shortRows.map((r) => r.name).join(", ")} in stock.` : `Not enough ${mat.label} in stock.`} Sending it will take stock below zero.</p>}
            {chosen && mat.id && <p className="sub" style={{ margin: "10px 0 0" }}>Taken out of stock now: <b>{linked.map((r) => `${r.need} ${r.unit} ${r.name}`).join(", ")}</b>. It comes back if you cancel.</p>}
          </Card>
          <Card title="Who does the work">
            <div className="fgrid">
              <PartyPicker label="Party" kind="vendor" value={partyName} onPick={(p) => { setPartyName(p.name); setF((x) => ({ ...x, partyId: p.id })); }} />
              <Input label="Work" list="jw-work" value={f.workType} maxLength={60} onChange={(e) => setF({ ...f, workType: e.target.value })} />
              <datalist id="jw-work">{WORK.map((w) => <option key={w} value={w} />)}</datalist>
              <Input label="Due" type="date" value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} />
              <Input label="Vehicle number (for the challan)" value={f.vehicleNo} maxLength={20} placeholder="GJ05AB1234" onChange={(e) => setF({ ...f, vehicleNo: e.target.value })} />
              {mat.id && godowns.length > 1 && <Sel label="Take stock from" value={godown} onChange={(e) => setGodown(e.target.value)}><option value="">Default godown</option>{godowns.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</Sel>}
              <Input label="Note" value={f.note} maxLength={300} onChange={(e) => setF({ ...f, note: e.target.value })} />
            </div>
          </Card>
        </div>
        <div className="sl-side">
          <Card title="How it goes"><div className="sl-rows"><span>1. Send for job work: the material goes out with a challan</span><span>2. Party works on it</span><span>3. Receive goods: the finished item comes into stock, with wastage and the job charge</span></div></Card>
        </div>
      </div>
    </>
  );
}
