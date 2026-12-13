"use client";
import { useCallback, useEffect, useState } from "react";
import { fillTemplate, templateVarCount, AUTO_SAMPLE, isMetaSample, AUTO_EVENTS, AUTO_INFO, templateNeedsInput, type AutoEvent, type WhatsappAutoRule, type WhatsappAutoState, type WhatsappTemplate } from "@dhagabook/shared";
import { whatsapp } from "../../../lib/api";
import { Btn, Card, Chip, Empty, PageHead, SkelBlock } from "../../../components/ds";
import { fmtDay } from "../../../components/sales-bits";
import { useSession } from "../../session";

const TONE = { queued: "yellow", sent: "green", failed: "red", skipped: "grey" } as const;
const LABEL = { queued: "Waiting", sent: "Sent", failed: "Failed", skipped: "Skipped" } as const;

function Rule({ r, tid, templates, onSaved }: { r: WhatsappAutoRule; tid: string; templates: WhatsappTemplate[]; onSaved: (x: WhatsappAutoRule) => void }) {
  const info = AUTO_INFO[r.event];
  const [v, setV] = useState(r);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => setV(r), [r]);
  async function save(next: WhatsappAutoRule) {
    setBusy(true); setErr("");
    try { onSaved(await whatsapp.setRule(tid, r.event, { enabled: next.enabled, templateId: next.templateId, days: next.days })); } catch (e) { setErr(e instanceof Error ? e.message : "Could not save"); setV(r); } finally { setBusy(false); }
  }
  // Only templates with the right number of blanks can be used: a mismatch is refused by WhatsApp or sends wrong values.
  const fit = templates.filter((t) => templateVarCount(t.body) === info.vars.length);
  const chosen = fit.find((t) => t.id === v.templateId);
  const dirty = v.templateId !== r.templateId || v.days !== r.days;
  return (
    <li className="wa-rule">
      <div className="wa-rule-h">
        <div><b>{info.title}</b><small className="muted">{info.when}</small></div>
        <label className="wa-sw"><input type="checkbox" role="switch" aria-label={`${info.title} on`} checked={v.enabled} disabled={busy} onChange={(e) => void save({ ...v, enabled: e.target.checked })} /><span aria-hidden="true" /></label>
      </div>
      <label className="fld">Template<span className="box"><select value={v.templateId ?? ""} onChange={(e) => setV({ ...v, templateId: e.target.value || null })}><option value="">Choose an approved template…</option>{fit.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></span></label>
      {info.daysLabel && <label className="fld">Send <span className="box"><input type="number" min={1} max={60} value={v.days} aria-label={info.daysLabel} onChange={(e) => setV({ ...v, days: Math.max(1, Math.min(60, Number(e.target.value) || 1)) })} /></span><small className="hint">{info.daysLabel}</small></label>}
      {chosen && <p className="hint" style={{ margin: 0 }}>Preview: {fillTemplate(chosen.body, AUTO_SAMPLE[r.event])}</p>}
      <small className="hint">Variables filled in order: {info.vars.map((x, i) => `{{${i + 1}}} ${x}`).join(", ")}</small>
      {err && <p className="ch-err" role="alert">{err}</p>}
      {dirty && <div className="wa-actions"><Btn busy={busy} onClick={() => void save(v)}>Save</Btn></div>}
    </li>
  );
}

export default function Automation() {
  const tid = useSession().team.id;
  const [st, setSt] = useState<WhatsappAutoState | null>(null);
  const [tpls, setTpls] = useState<WhatsappTemplate[]>([]);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => { const [a, t] = await Promise.all([whatsapp.automation(tid), whatsapp.templates(tid)]); setSt(a); setTpls(t.filter((x) => !isMetaSample(x.name) && !x.unsupported && !templateNeedsInput(x) && x.status === "approved")); }, [tid]);
  useEffect(() => { void load().catch(() => setSt({ rules: [], queue: [], counts: { queued: 0, sent: 0, failed: 0, skipped: 0 } })); }, [load]);
  async function run() {
    const q = st?.counts.queued ?? 0;
    if (!window.confirm(`Send waiting messages to customers now? ${q} ${q === 1 ? "message is" : "messages are"} already waiting, and new ones for bills and payments that match your rules will be added and sent. This cannot be undone.`)) return;
    setBusy(true); setMsg("");
    try { const r = await whatsapp.runAutomation(tid); setMsg(`Done: ${r.queued} new, ${r.sent} sent, ${r.failed} failed.`); await load(); } catch (e) { setMsg(e instanceof Error ? e.message : "Could not run"); } finally { setBusy(false); }
  }
  return (
    <>
      <PageHead crumbs={[{ href: "/app/whatsapp", label: "WhatsApp" }, { label: "Automatic messages" }]} title="Automatic messages" sub="Bills, payments and reminders sent by themselves" primary={{ label: "Run now", icon: "check", onClick: run, busy, inline: true }} />
      {msg && <p className="wa-ok" role="status">{msg}</p>}
      {!st ? <SkelBlock lines={6} /> : (
        <>
          {tpls.length === 0 && <p className="ch-win closed" role="status">No approved template yet. Make one under <a href="/app/whatsapp/templates" style={{ textDecoration: "underline" }}>Templates</a> and send it to Meta; it can be used here once approved.</p>}
          <p className="hint" style={{ margin: "0 0 12px" }}>Messages go out when you press Run now, and once every day on their own. A message is sent once per bill or payment, only for things created after you switch a rule on. Customers who opted out or have no phone are skipped.</p>
          <ul className="wa-rules" aria-label="Rules">{AUTO_EVENTS.map((e: AutoEvent) => { const r = st.rules.find((x) => x.event === e); return r ? <Rule key={e} r={r} tid={tid} templates={tpls} onSaved={(x) => setSt({ ...st, rules: st.rules.map((q) => q.event === x.event ? x : q) })} /> : null; })}</ul>
          <div className="wa-counts">
            {(["queued", "sent", "failed", "skipped"] as const).map((k) => <div key={k} className="wa-count"><b>{st.counts[k]}</b><span>{LABEL[k]}</span></div>)}
          </div>
          <Card title="Recent automatic messages">
            {st.queue.length === 0 ? <Empty>Nothing yet. Switch a rule on and press Run now.</Empty> : (
              <ul className="wa-list" aria-label="Queue">
                {st.queue.map((q) => (
                  <li key={q.id}>
                    <span className="wl-name">{q.partyName || `+${q.peer}`}<small className="muted" style={{ fontWeight: 400 }}> {AUTO_INFO[q.event].title}</small></span>
                    <span className="wl-when">{fmtDay(q.at.slice(0, 10))}</span>
                    <span className="wl-msg"><Chip tone={TONE[q.status]}>{LABEL[q.status]}</Chip>{q.attempts > 1 ? ` · tried ${q.attempts} times` : ""}</span>
                    <span className="wl-tick">{q.status === "failed" && <Btn kind="secondary" onClick={() => { void whatsapp.retryQueue(tid, q.id).then(load); }}>Try again</Btn>}</span>
                    {q.error && <span className="wl-err">{q.error}</span>}
                  </li>))}
              </ul>)}
          </Card>
        </>)}
    </>
  );
}
