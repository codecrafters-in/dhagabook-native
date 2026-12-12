"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { isMetaSample, templateNeedsInput, templateVarCount, type WhatsappAudienceEstimate, type WhatsappTemplate } from "@dhagabook/shared";
import { whatsapp } from "../../../../lib/api";
import { Btn, Card, LinkBtn, PageHead, SkelBlock } from "../../../../components/ds";
import { TemplatePreview } from "../../../../components/wa-preview";
import { useSession } from "../../../session";

type V = { source: "name" | "text"; text: string };

export default function NewBroadcast() {
  const tid = useSession().team.id, router = useRouter();
  const [tpls, setTpls] = useState<WhatsappTemplate[] | null>(null);
  const [name, setName] = useState("");
  const [tplId, setTplId] = useState("");
  const [vars, setVars] = useState<V[]>([]);
  const [kind, setKind] = useState("customer");
  const [city, setCity] = useState("");
  const [est, setEst] = useState<WhatsappAudienceEstimate | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => { void whatsapp.templates(tid).then((l) => setTpls(l.filter((t) => !isMetaSample(t.name) && t.status === "approved" && !t.unsupported && !templateNeedsInput(t))), () => setTpls([])); }, [tid]);
  useEffect(() => { const h = setTimeout(() => { void whatsapp.estimate(tid, kind, city.trim()).then(setEst, () => setEst(null)); }, 250); return () => clearTimeout(h); }, [tid, kind, city]);
  const t = tpls?.find((x) => x.id === tplId);
  const n = t ? templateVarCount(t.body) : 0;
  function pick(id: string) { setTplId(id); const x = tpls?.find((q) => q.id === id); setVars(x ? Array.from({ length: templateVarCount(x.body) }, (_, i) => ({ source: i === 0 ? "name" : "text", text: "" })) : []); }
  const preview = vars.map((v, i) => (v.source === "name" ? "Customer name" : v.text || `{{${i + 1}}}`));
  async function make() {
    setBusy(true); setErr("");
    try { const b = await whatsapp.createBroadcast(tid, { name, templateId: tplId, vars, audience: { kind, city: city.trim(), partyIds: [] } }); router.push(`/app/whatsapp/broadcast/${b.id}`); } catch (e) { setErr(e instanceof Error ? e.message : "Could not save"); setBusy(false); }
  }
  return (
    <>
      <PageHead crumbs={[{ href: "/app/whatsapp", label: "WhatsApp" }, { href: "/app/whatsapp/broadcast", label: "Broadcasts" }, { label: "New" }]} title="New broadcast" sub="Step 1: what to send and to whom. Step 2: review, then send or schedule."><LinkBtn kind="secondary" href="/app/whatsapp/broadcast">Cancel</LinkBtn></PageHead>
      {!tpls ? <SkelBlock lines={6} /> : (
        <div className="wa-tform">
          <div style={{ display: "grid", gap: 16 }}>
            <Card title="Message">
              <label className="fld">Name (only you see this)<span className="box"><input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Diwali new arrivals" /></span></label>
              <label className="fld">Template<span className="box"><select value={tplId} onChange={(e) => pick(e.target.value)}><option value="">Choose an approved template…</option>{tpls.map((x) => <option key={x.id} value={x.id}>{x.name}{x.category === "MARKETING" ? " (marketing)" : ""}</option>)}</select></span></label>
              {tpls.length === 0 && <p className="hint">No approved template yet. Make one under Templates and send it to Meta first.</p>}
              {t && n > 0 && <fieldset className="fld"><legend>Fill the variables</legend>
                {vars.map((v, i) => (
                  <div key={i} className="wa-ex">
                    <span style={{ minWidth: 44 }}>{`{{${i + 1}}}`}</span>
                    <span className="box" style={{ flex: "0 0 150px" }}><select aria-label={`Source of variable ${i + 1}`} value={v.source} onChange={(e) => setVars(vars.map((q, k) => k === i ? { ...q, source: e.target.value as V["source"] } : q))}><option value="name">Customer name</option><option value="text">Same text for all</option></select></span>
                    {v.source === "text" && <input aria-label={`Text for variable ${i + 1}`} value={v.text} maxLength={200} onChange={(e) => setVars(vars.map((q, k) => k === i ? { ...q, text: e.target.value } : q))} />}
                  </div>))}
              </fieldset>}
            </Card>
            <Card title="Who gets it">
              <div className="wa-two">
                <label className="fld">Customers who are<span className="box"><select value={kind} onChange={(e) => setKind(e.target.value)}><option value="customer">Customers</option><option value="agent">Agents</option><option value="vendor">Vendors</option></select></span></label>
                <label className="fld">City (optional)<span className="box"><input value={city} maxLength={60} onChange={(e) => setCity(e.target.value)} placeholder="All cities" /></span></label>
              </div>
              {est && (
                <div className="bc-est" role="status" aria-live="polite">
                  <b>{est.sendable} will get it</b>
                  <small>{est.total} match · {est.noPhone} without a phone number · {est.optedOut} opted out</small>
                  <small>Meta charges per message. For marketing messages that is roughly Rs {est.costRs.toLocaleString("en-IN")} for {est.sendable} (about Rs 0.86 each; check Meta's current rate).</small>
                </div>)}
            </Card>
          </div>
          <Card title="Preview">{t ? <TemplatePreview t={t} vars={preview} /> : <p className="hint">Choose a template to see the message.</p>}</Card>
        </div>)}
      {err && <p className="ch-err" role="alert">{err}</p>}
      <div className="wa-actions"><Btn busy={busy} disabled={!name.trim() || !tplId || !est?.sendable} onClick={make}>Review and send</Btn></div>
    </>
  );
}
