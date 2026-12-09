"use client";
import { useCallback, useEffect, useState } from "react";
import { STARTER_TEMPLATES, templateVarCount, type WhatsappTemplate } from "@dhagabook/shared";
import { whatsapp } from "../../../lib/api";
import { Btn, Card, Chip, Empty, LinkBtn, PageHead, SkelBlock } from "../../../components/ds";
import { TemplatePreview } from "../../../components/wa-preview";
import { useSession } from "../../session";

type Draft = Omit<WhatsappTemplate, "id" | "status" | "rejectReason" | "updatedAt">;
const BLANK: Draft = { name: "", language: "en", category: "UTILITY", headerText: "", body: "", footer: "", examples: [] };
const LANGS: [string, string][] = [["en", "English"], ["hi", "Hindi"], ["gu", "Gujarati"], ["en_US", "English (US)"]];
const TONE = { draft: "grey", pending: "yellow", approved: "green", rejected: "red", paused: "yellow", disabled: "red" } as const;
const LABEL = { draft: "Draft", pending: "Waiting for Meta", approved: "Approved", rejected: "Rejected", paused: "Paused", disabled: "Disabled" } as const;

export default function Templates() {
  const tid = useSession().team.id;
  const [list, setList] = useState<WhatsappTemplate[] | null>(null);
  const [edit, setEdit] = useState<{ id?: string; d: Draft } | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState("");
  const load = useCallback(() => whatsapp.templates(tid).then(setList, () => setList([])), [tid]);
  useEffect(() => { void load(); }, [load]);
  const say = (ok: boolean, text: string) => setMsg({ ok, text });
  const fail = (e: unknown) => say(false, e instanceof Error ? e.message : "Something went wrong");

  async function save() {
    if (!edit) return; setBusy("save"); setMsg(null);
    const n = templateVarCount(edit.d.body);
    try { await whatsapp.saveTemplate(tid, { ...edit.d, examples: edit.d.examples.slice(0, n) }, edit.id); setEdit(null); say(true, "Template saved as a draft. Send it to Meta when you are ready."); await load(); } catch (e) { fail(e); } finally { setBusy(""); }
  }
  async function act(key: string, fn: () => Promise<string | void>) { setBusy(key); setMsg(null); try { const r = await fn(); if (r) say(true, r); await load(); } catch (e) { fail(e); } finally { setBusy(""); } }

  if (edit) {
    const d = edit.d, n = templateVarCount(d.body), set = (p: Partial<Draft>) => setEdit({ ...edit, d: { ...d, ...p } });
    const ex = Array.from({ length: Math.min(n, 10) }, (_, i) => d.examples[i] ?? "");
    return (
      <>
        <PageHead title={edit.id ? "Edit template" : "New template"} sub="Messages you can send any time, even after 24 hours. Meta approves them first." />
        <div className="wa-tform">
          <Card title="Message">
            <label className="fld">Name<span className="box"><input value={d.name} onChange={(e) => set({ name: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "_") })} placeholder="invoice_ready" maxLength={60} /></span><small className="hint">Small letters, numbers and underscores. Cannot change after Meta approves.</small></label>
            <div className="wa-two">
              <label className="fld">Language<span className="box"><select value={d.language} onChange={(e) => set({ language: e.target.value })}>{LANGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></span></label>
              <label className="fld">Type<span className="box"><select value={d.category} onChange={(e) => set({ category: e.target.value as Draft["category"] })}><option value="UTILITY">Utility (bills, orders, reminders)</option><option value="MARKETING">Marketing (offers, new designs)</option></select></span></label>
            </div>
            <label className="fld">Header (optional)<span className="box"><input value={d.headerText} onChange={(e) => set({ headerText: e.target.value })} maxLength={60} /></span></label>
            <label className="fld">Message<textarea className="area" rows={5} value={d.body} onChange={(e) => set({ body: e.target.value })} maxLength={1024} placeholder="Hello {{1}}, your invoice {{2}} is ready." /><small className="hint">Use {"{{1}}"}, {"{{2}}"} … for names and amounts. {d.body.length}/1024</small></label>
            <label className="fld">Footer (optional)<span className="box"><input value={d.footer} onChange={(e) => set({ footer: e.target.value })} maxLength={60} /></span></label>
            {n > 0 && <fieldset className="fld"><legend>Example values (Meta needs these)</legend>
              {ex.map((v, i) => <label key={i} className="wa-ex"><span style={{ minWidth: 44 }}>{`{{${i + 1}}}`}</span><input value={v} aria-label={`Example for variable ${i + 1}`} onChange={(e) => { const x = [...ex]; x[i] = e.target.value; set({ examples: x }); }} /></label>)}</fieldset>}
          </Card>
          <Card title="Preview"><TemplatePreview t={d} vars={ex} /></Card>
        </div>
        {msg && <p className={msg.ok ? "wa-ok" : "ch-err"} role="alert">{msg.text}</p>}
        <div className="wa-actions"><Btn busy={busy === "save"} onClick={save}>Save draft</Btn><Btn kind="secondary" onClick={() => { setEdit(null); setMsg(null); }}>Cancel</Btn></div>
      </>
    );
  }

  return (
    <>
      <PageHead title="Templates" sub="Pre-approved messages for bills, reminders and offers">
        <Btn busy={busy === "sync"} kind="secondary" onClick={() => act("sync", async () => { const r = await whatsapp.syncTemplates(tid); if (r.error) throw new Error(r.error); return "Status updated from Meta."; })}>Check status with Meta</Btn>
        <Btn onClick={() => { setMsg(null); setEdit({ d: BLANK }); }}>New template</Btn>
        <LinkBtn kind="secondary" href="/app/whatsapp">Overview</LinkBtn>
      </PageHead>
      {msg && <p className={msg.ok ? "wa-ok" : "ch-err"} role="alert">{msg.text}</p>}
      {!list ? <SkelBlock lines={5} /> : (
        <>
          {list.length === 0 && <Empty>No templates yet. Start from one below or make your own.</Empty>}
          <ul className="wa-tlist" aria-label="Templates">
            {list.map((t) => (
              <li key={t.id} className="wa-tcard">
                <div className="wa-thead"><b>{t.name}</b><small className="hint">{t.language} · {t.category === "UTILITY" ? "Utility" : "Marketing"}</small><Chip tone={TONE[t.status]}>{LABEL[t.status]}</Chip></div>
                <TemplatePreview t={t} vars={t.examples} />
                {t.rejectReason && <p className="wl-err">{t.rejectReason}</p>}
                <div className="wa-actions">
                  {(t.status === "draft" || t.status === "rejected") && <Btn busy={busy === `s${t.id}`} onClick={() => act(`s${t.id}`, async () => { const r = await whatsapp.submitTemplate(tid, t.id); if (r.error) throw new Error(r.error); return "Sent to Meta. Approval usually takes a few minutes; use Check status."; })}>Send to Meta</Btn>}
                  {(t.status === "draft" || t.status === "rejected") && <Btn kind="secondary" onClick={() => { setMsg(null); setEdit({ id: t.id, d: { name: t.name, language: t.language, category: t.category, headerText: t.headerText, body: t.body, footer: t.footer, examples: t.examples } }); }}>Edit</Btn>}
                  <Btn kind="secondary" onClick={() => { setMsg(null); setEdit({ d: { name: `${t.name}_2`, language: t.language, category: t.category, headerText: t.headerText, body: t.body, footer: t.footer, examples: t.examples } }); }}>Copy</Btn>
                  <Btn kind="secondary" busy={busy === `d${t.id}`} onClick={() => { if (window.confirm(`Delete template ${t.name}?`)) void act(`d${t.id}`, async () => { await whatsapp.deleteTemplate(tid, t.id); return "Template deleted."; }); }}>Delete</Btn>
                </div>
              </li>))}
          </ul>
          <Card title="Start from an example">
            <ul className="wa-starters">
              {STARTER_TEMPLATES.filter((s) => !list.some((t) => t.name === s.t.name && t.language === s.t.language)).map((s) => (
                <li key={s.t.name}><span><b>{s.title}</b><small className="hint">{s.t.category === "UTILITY" ? "Utility" : "Marketing"}</small></span><Btn kind="secondary" onClick={() => { setMsg(null); setEdit({ d: { ...s.t } }); }}>Use</Btn></li>))}
            </ul>
          </Card>
        </>)}
    </>
  );
}
