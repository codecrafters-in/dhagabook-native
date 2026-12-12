"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { isMetaSample, STARTER_EQUIV, STARTER_TEMPLATES, templateEditableHere, templateVarCount, whatsappNumber, type WhatsappTemplate } from "@dhagabook/shared";
import { whatsapp } from "../../../lib/api";
import { Btn, Card, Chip, Empty, Input, PageHead, SearchBox, SkelBlock, TabsBar } from "../../../components/ds";
import { TemplatePreview } from "../../../components/wa-preview";
import { useSession } from "../../session";

type Draft = Omit<WhatsappTemplate, "id" | "status" | "rejectReason" | "updatedAt">;
const BLANK: Draft = { name: "", language: "en", category: "UTILITY", headerText: "", body: "", footer: "", examples: [] };
const LANGS: [string, string][] = [["en", "English"], ["hi", "Hindi"], ["gu", "Gujarati"], ["en_US", "English (US)"]];
const TONE = { draft: "grey", pending: "yellow", approved: "green", rejected: "red", paused: "yellow", disabled: "red" } as const;
const LABEL = { draft: "Draft", pending: "Waiting for Meta", approved: "Approved", rejected: "Rejected", paused: "Paused", disabled: "Disabled" } as const;

const toB64 = (f: File) => new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1] ?? ""); r.onerror = () => rej(new Error("Could not read the file")); r.readAsDataURL(f); });

/** What a template carries besides its text, so people know what it will send. */
function Tags({ t }: { t: WhatsappTemplate }) {
  const tags: string[] = [];
  if (t.headerFormat === "DOCUMENT") tags.push("PDF attached"); else if (t.headerFormat === "IMAGE") tags.push("Photo header"); else if (t.headerFormat === "VIDEO") tags.push("Video header"); else if (t.headerFormat === "LOCATION") tags.push("Location header");
  for (const b of t.buttons ?? []) tags.push(`Button: ${b.text}`);
  return tags.length ? <div className="wa-tags" aria-label="Includes">{tags.map((x) => <span key={x} className="wa-tag">{x}</span>)}</div> : null;
}

/** Send one approved template to a number: fills the variables, attaches the PDF or photo and the button link value when the template needs them. */
function SendPanel({ t, tid, onDone }: { t: WhatsappTemplate; tid: string; onDone: (ok: boolean, text: string) => void }) {
  const n = templateVarCount(t.body), urlBtns = (t.buttons ?? []).filter((b) => b.type === "URL" && /\{\{\d\}\}$/.test(b.url ?? ""));
  const [to, setTo] = useState(""), [vars, setVars] = useState<string[]>(() => Array.from({ length: n }, (_, i) => t.examples[i] ?? "")), [bv, setBv] = useState<string[]>(urlBtns.map(() => "")), [file, setFile] = useState<File | null>(null), [busy, setBusy] = useState(false);
  const needFile = t.headerFormat === "DOCUMENT" || t.headerFormat === "IMAGE";
  async function go() {
    setBusy(true);
    try {
      const f = file ? { filename: file.name, mime: file.type, base64: await toB64(file) } : undefined;
      const r = await whatsapp.sendTemplate(tid, whatsappNumber(to), { templateId: t.id, vars, buttonVars: bv, ...(f ? { file: f } : {}) });
      onDone(!r.error, r.error ?? `Sent to +${whatsappNumber(to)}.`);
    } catch (e) { onDone(false, e instanceof Error ? e.message : "Could not send"); } finally { setBusy(false); }
  }
  return (
    <div className="wa-send" role="group" aria-label={`Send ${t.name}`}>
      <Input label="Send to (WhatsApp number)" inputMode="tel" value={to} onChange={(e) => setTo(e.target.value)} hint={whatsappNumber(to) ? `Goes to +${whatsappNumber(to)}` : "With or without +91"} />
      {vars.map((v, i) => <Input key={i} label={`Variable {{${i + 1}}}`} value={v} onChange={(e) => setVars(vars.map((x, j) => (j === i ? e.target.value : x)))} />)}
      {urlBtns.map((b, i) => <Input key={b.text} label={`Button "${b.text}": ${b.url}`} value={bv[i] ?? ""} onChange={(e) => setBv(bv.map((x, j) => (j === i ? e.target.value : x)))} />)}
      {needFile && <label className="fld">{t.headerFormat === "DOCUMENT" ? "PDF to attach" : "Photo to attach"}<input type="file" accept={t.headerFormat === "DOCUMENT" ? "application/pdf" : "image/jpeg,image/png"} onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label>}
      <div><Btn busy={busy} disabled={!whatsappNumber(to) || (needFile && !file)} onClick={() => void go()}>Send now</Btn></div>
    </div>
  );
}

export default function Templates() {
  const tid = useSession().team.id;
  const [list, setList] = useState<WhatsappTemplate[] | null>(null);
  const [edit, setEdit] = useState<{ id?: string; d: Draft; meta?: boolean } | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const seenTab = useRef(false);
  const [busy, setBusy] = useState(""), [tab, setTab] = useState("all"), [q, setQ] = useState(""), [sendId, setSendId] = useState("");
  const own = (list ?? []).filter((t) => !isMetaSample(t.name)), samples = (list ?? []).filter((t) => isMetaSample(t.name));
  const load = useCallback(() => whatsapp.templates(tid).then((l) => { setList(l); setTab((t) => (t === "all" && !seenTab.current && l.some((x) => x.status === "approved" && !isMetaSample(x.name)) ? "approved" : t)); seenTab.current = true; }, () => setList([])), [tid]);
  useEffect(() => { void load(); }, [load]);
  const say = (ok: boolean, text: string) => setMsg({ ok, text });
  const fail = (e: unknown) => say(false, e instanceof Error ? e.message : "Something went wrong");

  async function save() {
    if (!edit) return; setBusy("save"); setMsg(null);
    const n = templateVarCount(edit.d.body);
    if (edit.id && edit.meta) {
      try {
        const r = await whatsapp.editTemplate(tid, edit.id, { headerText: edit.d.headerText, body: edit.d.body, footer: edit.d.footer, examples: edit.d.examples.slice(0, n) });
        if (r.error) throw new Error(r.error);
        setEdit(null); say(true, "Sent to Meta for approval again. It usually takes up to a day; meanwhile it cannot be sent."); await load();
      } catch (e) { fail(e); } finally { setBusy(""); }
      return;
    }
    try { await whatsapp.saveTemplate(tid, { ...edit.d, examples: edit.d.examples.slice(0, n) }, edit.id); setEdit(null); say(true, "Template saved as a draft. Send it to Meta when you are ready."); await load(); } catch (e) { fail(e); } finally { setBusy(""); }
  }
  async function act(key: string, fn: () => Promise<string | void>) { setBusy(key); setMsg(null); try { const r = await fn(); if (r) say(true, r); await load(); } catch (e) { fail(e); } finally { setBusy(""); } }

  if (edit) {
    const d = edit.d, n = templateVarCount(d.body), set = (p: Partial<Draft>) => setEdit({ ...edit, d: { ...d, ...p } });
    const ex = Array.from({ length: Math.min(n, 10) }, (_, i) => d.examples[i] ?? "");
    return (
      <>
        <PageHead crumbs={[{ href: "/app/whatsapp", label: "WhatsApp" }, { href: "/app/whatsapp/templates", label: "Templates" }, { label: edit.id ? "Edit" : "New" }]} title={edit.meta ? "Edit and send for approval" : edit.id ? "Edit template" : "New template"} sub="Messages you can send any time, even after 24 hours. Meta approves them first." />
        <div className="wa-tform">
          <Card title="Message">
            <label className="fld">Name<span className="box"><input disabled={!!edit.meta} value={d.name} onChange={(e) => set({ name: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "_") })} placeholder="invoice_ready" maxLength={60} /></span><small className="hint">Small letters, numbers and underscores. Cannot change after Meta approves.</small></label>
            <div className="wa-two">
              <label className="fld">Language<span className="box"><select disabled={!!edit.meta} value={d.language} onChange={(e) => set({ language: e.target.value })}>{LANGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></span></label>
              <label className="fld">Type<span className="box"><select disabled={!!edit.meta} value={d.category} onChange={(e) => set({ category: e.target.value as Draft["category"] })}><option value="UTILITY">Utility (bills, orders, reminders)</option><option value="MARKETING">Marketing (offers, new designs)</option></select></span></label>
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
        <div className="wa-actions"><Btn busy={busy === "save"} onClick={save}>{edit.meta ? "Send for approval" : "Save draft"}</Btn><Btn kind="secondary" onClick={() => { setEdit(null); setMsg(null); }}>Cancel</Btn></div>
      </>
    );
  }

  return (
    <>
      <PageHead crumbs={[{ href: "/app/whatsapp", label: "WhatsApp" }, { label: "Templates" }]} title="Templates" sub="Pre-approved messages for bills, reminders and offers">
        <Btn busy={busy === "sync"} kind="secondary" onClick={() => act("sync", async () => { const r = await whatsapp.syncTemplates(tid); if (r.error) throw new Error(r.error); return `Found ${r.found} in Meta${r.added ? `, ${r.added} new here` : ""}. ${r.usable} can be used now.`; })}>Import from Meta</Btn>
        <Btn onClick={() => { setMsg(null); setEdit({ d: BLANK }); }}>New template</Btn>
      </PageHead>
      {msg && <p className={msg.ok ? "wa-ok" : "ch-err"} role="alert">{msg.text}</p>}
      {!list ? <SkelBlock lines={5} /> : (
        <>
          {list.length === 0 && <Empty>No templates yet. Start from one below or make your own.</Empty>}
          {list.length > 0 && <>
            <TabsBar items={[{ id: "all", label: `All (${own.length})` }, { id: "approved", label: `Approved (${own.filter((t) => t.status === "approved").length})` }, { id: "pending", label: `Waiting (${own.filter((t) => t.status === "pending").length})` }, { id: "draft", label: `Drafts (${own.filter((t) => t.status === "draft").length})` }, { id: "rejected", label: `Rejected (${own.filter((t) => ["rejected", "paused", "disabled"].includes(t.status)).length})` }, ...(samples.length ? [{ id: "samples", label: `Meta samples (${samples.length})` }] : [])]} value={tab} onChange={setTab} />
            <SearchBox value={q} onChange={setQ} placeholder="Search templates" />
          </>}
          <ul className="wa-tlist" aria-label="Templates">
            {(tab === "samples" ? samples : own).filter((t) => (tab === "all" || tab === "samples" || (tab === "rejected" ? ["rejected", "paused", "disabled"].includes(t.status) : t.status === tab)) && (!q || `${t.name} ${t.body}`.toLowerCase().includes(q.toLowerCase()))).map((t) => (
              <li key={t.id} className="wa-tcard">
                <div className="wa-thead"><b>{t.name}</b><small className="hint">{t.language} · {t.category === "UTILITY" ? "Utility" : "Marketing"}</small><Chip tone={TONE[t.status]}>{LABEL[t.status]}</Chip></div>
                <TemplatePreview t={t} vars={t.examples} />
                <Tags t={t} />
                {t.unsupported && <p className="wl-err">{t.unsupported}</p>}
                {t.rejectReason && <p className="wl-err">{t.rejectReason}</p>}
                <div className="wa-actions">
                  {t.status === "approved" && !t.unsupported && <Btn onClick={() => setSendId(sendId === t.id ? "" : t.id)}>{sendId === t.id ? "Close" : "Send"}</Btn>}
                  {(t.status === "draft" || t.status === "rejected") && <Btn busy={busy === `s${t.id}`} onClick={() => act(`s${t.id}`, async () => { const r = await whatsapp.submitTemplate(tid, t.id); if (r.error) throw new Error(r.error); return "Sent to Meta. Approval usually takes a few minutes; use Check status."; })}>Send to Meta</Btn>}
                  {(t.status === "draft" || t.status === "rejected") && <Btn kind="secondary" onClick={() => { setMsg(null); setEdit({ id: t.id, d: { name: t.name, language: t.language, category: t.category, headerText: t.headerText, body: t.body, footer: t.footer, examples: t.examples } }); }}>Edit</Btn>}
                  {(t.status === "approved" || t.status === "paused") && templateEditableHere(t) && <Btn kind="secondary" onClick={() => { setMsg(null); setEdit({ id: t.id, meta: true, d: { name: t.name, language: t.language, category: t.category, headerText: t.headerText, body: t.body, footer: t.footer, examples: t.examples } }); }}>Edit and resubmit</Btn>}
                  <Btn kind="secondary" onClick={() => { setMsg(null); setEdit({ d: { name: `${t.name}_2`, language: t.language, category: t.category, headerText: t.headerText, body: t.body, footer: t.footer, examples: t.examples } }); }}>Copy</Btn>
                  <Btn kind="secondary" busy={busy === `d${t.id}`} onClick={() => { if (window.confirm(`Delete template ${t.name}?`)) void act(`d${t.id}`, async () => { await whatsapp.deleteTemplate(tid, t.id); return "Template deleted."; }); }}>Delete</Btn>
                </div>
                {sendId === t.id && <SendPanel t={t} tid={tid} onDone={(ok, text) => { say(ok, text); if (ok) setSendId(""); }} />}
              </li>))}
          </ul>
          {list.length > 0 && !list.some((t) => t.status === "approved") && <p className="ch-win closed" role="status">No approved template yet. Made some in Meta? Press Import from Meta. Otherwise start from an example below and send it for approval.</p>}
          <Card title="Start from an example">
            <ul className="wa-starters">
              {STARTER_TEMPLATES.filter((s) => !list.some((t) => t.name === s.t.name || (STARTER_EQUIV[s.t.name] ?? []).includes(t.name))).map((s) => (
                <li key={s.t.name}><span><b>{s.title}</b><small className="hint">{s.t.category === "UTILITY" ? "Utility" : "Marketing"}</small></span><Btn kind="secondary" onClick={() => { setMsg(null); setEdit({ d: { ...s.t } }); }}>Use</Btn></li>))}
            </ul>
          </Card>
        </>)}
    </>
  );
}
