"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { templateNeedsInput, templateVarCount, type WhatsappChatMessage, type WhatsappConversation, type WhatsappTemplate, type WhatsappThread } from "@dhagabook/shared";
import { whatsapp } from "../../../lib/api";
import { Btn, Chip, Empty, Ico, LinkBtn, PageHead, SkelBlock } from "../../../components/ds";
import { Ticks } from "../../../components/wa-bits";
import { TemplatePreview } from "../../../components/wa-preview";
import { useSession } from "../../session";

const when = (iso: string) => { const d = new Date(iso), t = new Date(); return d.toDateString() === t.toDateString() ? d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }) : d.toLocaleDateString("en-IN", { day: "2-digit", month: "short" }); };
const preview = (c: WhatsappConversation) => c.lastBody || ({ image: "Photo", video: "Video", audio: "Voice note", document: "Document" } as Record<string, string>)[c.lastKind] || "Message";
const toBase64 = (f: File) => new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1] ?? ""); r.onerror = () => rej(new Error("Could not read the file")); r.readAsDataURL(f); });

function Media({ m, tid }: { m: WhatsappChatMessage; tid: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => { if (m.hasMedia && m.direction === "in" && /^(image|video|audio)/.test(m.kind)) void whatsapp.mediaUrl(tid, m.id).then(setUrl, () => setErr("File no longer available")); }, [m, tid]);
  if (!m.hasMedia && m.direction === "in") return null;
  if (m.kind === "image" && url) return <img className="ch-img" src={url} alt={m.body || "Photo from customer"} />;
  if (m.kind === "video" && url) return <video className="ch-img" src={url} controls />;
  if (m.kind === "audio" && url) return <audio src={url} controls />;
  const open = async () => { try { const u = await whatsapp.mediaUrl(tid, m.id); const a = document.createElement("a"); a.href = u; a.download = m.filename || "file"; a.click(); } catch { setErr("File no longer available"); } };
  if (m.direction === "in") return err ? <small className="muted">{err}</small> : <small className="muted">Loading…</small>;
  return m.filename ? <button className="ch-file" onClick={open} type="button"><Ico n="plus" size={16} />{m.filename}</button> : null;
}

function TemplateSender({ tid, peer, onSent, name }: { tid: string; peer: string; onSent: (t: WhatsappThread) => void; name: string | null }) {
  const [list, setList] = useState<WhatsappTemplate[] | null>(null);
  const [id, setId] = useState("");
  const [vars, setVars] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => { void whatsapp.templates(tid).then((l) => { const a = l.filter((x) => x.status === "approved" && !x.unsupported && !templateNeedsInput(x)); setList(a); }, () => setList([])); }, [tid]);
  const t = list?.find((x) => x.id === id);
  const n = t ? templateVarCount(t.body) : 0;
  function pick(v: string) { setId(v); const x = list?.find((q) => q.id === v); setVars(x ? Array.from({ length: templateVarCount(x.body) }, (_, i) => (i === 0 && name ? name : "")) : []); setErr(""); }
  async function send() {
    if (!t) return; setBusy(true); setErr("");
    try { const r = await whatsapp.sendTemplate(tid, peer, { templateId: t.id, vars }); if (r.error) setErr(r.error); else { onSent(r); setId(""); } } catch (e) { setErr(e instanceof Error ? e.message : "Could not send"); } finally { setBusy(false); }
  }
  if (!list) return null;
  if (list.length === 0) return <p className="ch-win">No approved template yet. <Link href="/app/whatsapp/templates" style={{ textDecoration: "underline" }}>Make one</Link> to message this customer.</p>;
  return (
    <div className="ch-tpl">
      <label className="fld">Send a template<span className="box"><select value={id} onChange={(e) => pick(e.target.value)}><option value="">Choose a template…</option>{list.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></span></label>
      {t && n > 0 && vars.map((v, i) => <label key={i} className="wa-ex"><span style={{ minWidth: 44 }}>{`{{${i + 1}}}`}</span><input value={v} aria-label={`Value for variable ${i + 1}`} onChange={(e) => setVars(vars.map((q, k) => k === i ? e.target.value : q))} /></label>)}
      {t && <TemplatePreview t={t} vars={vars.map((v) => v)} />}
      {err && <p className="ch-err" role="alert">{err}</p>}
      {t && <Btn busy={busy} onClick={send} disabled={vars.filter((v) => v.trim()).length < n}>Send template</Btn>}
    </div>
  );
}

function Chat({ peer, tid }: { peer: string; tid: string }) {
  const [t, setT] = useState<WhatsappThread | null>(null);
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const load = useCallback(async () => { const x = await whatsapp.thread(tid, peer); setT(x); void whatsapp.markRead(tid, peer); }, [tid, peer]);
  useEffect(() => { setT(null); setErr(""); void load().catch(() => setErr("Could not load this chat")); }, [load]);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [t?.messages.length]);
  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (busy || (!text.trim() && !file)) return;
    setBusy(true); setErr("");
    try {
      const r = await whatsapp.reply(tid, peer, { text: text.trim(), file: file ? { filename: file.name, mime: file.type || "application/octet-stream", base64: await toBase64(file) } : undefined });
      setT(r); if (r.error) setErr(r.error); else { setText(""); setFile(null); }
    } catch (x) { setErr(x instanceof Error ? x.message : "Could not send"); } finally { setBusy(false); }
  }
  if (!t) return err ? <Empty>{err}</Empty> : <SkelBlock lines={6} />;
  return (
    <div className="ch-thread">
      <header className="ch-head">
        <b>{t.partyName ?? `+${t.peer}`}</b>
        <small className="muted"> +{t.peer}</small>
        {t.partyId && <Link href={`/app/parties/${t.partyId}`} className="ch-link">Open customer</Link>}
        <Link href={`/app/whatsapp/share?peer=${t.peer}`} className="ch-link">Share designs</Link>
        {t.optedOut && <Chip tone="grey">Opted out</Chip>}
      </header>
      <div className="ch-msgs" role="log" aria-label="Messages">
        {t.messages.map((m) => (
          <div key={m.id} className={`ch-b ${m.direction}`}>
            <Media m={m} tid={tid} />
            {m.body && <span>{m.body}</span>}
            <small className="ch-meta">{when(m.at)} {m.direction === "out" && <Ticks status={m.status} error={m.error} />}</small>
            {m.error && <small className="wl-err">{m.error}</small>}
          </div>))}
        <div ref={end} />
      </div>
      {t.windowOpen
        ? <p className="ch-win">You can reply freely until {when(t.windowEndsAt!)} (24 hours after their last message).</p>
        : <p className="ch-win closed" role="status">This customer has not written in the last 24 hours. WhatsApp only allows approved template messages now.</p>}
      {!t.windowOpen && !t.optedOut && <TemplateSender tid={tid} peer={peer} name={t.partyName} onSent={(r) => { setT(r); setErr(""); }} />}
      {err && <p className="ch-err" role="alert">{err}</p>}
      <form className="ch-form" onSubmit={send}>
        <label className="ch-attach" title="Attach a file"><Ico n="plus" size={18} /><span className="sr">Attach a file</span>
          <input type="file" hidden accept="image/jpeg,image/png,video/mp4,audio/mpeg,audio/ogg,application/pdf,.doc,.docx,.xls,.xlsx" disabled={!t.windowOpen} onChange={(e) => { setFile(e.target.files?.[0] ?? null); e.target.value = ""; }} /></label>
        <div className="ch-in">
          {file && <span className="ch-chip">{file.name}<button type="button" aria-label="Remove file" onClick={() => setFile(null)}>×</button></span>}
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder={t.windowOpen ? "Type a message" : "Window closed"} aria-label="Message" disabled={!t.windowOpen} maxLength={1000} />
        </div>
        <Btn type="submit" busy={busy} disabled={!t.windowOpen || (!text.trim() && !file)}>Send</Btn>
      </form>
    </div>
  );
}

function Inbox() {
  const s = useSession(); const tid = s.team.id;
  const router = useRouter(); const peer = useSearchParams().get("peer");
  const [items, setItems] = useState<WhatsappConversation[] | null>(null);
  const [q, setQ] = useState("");
  const load = useCallback(() => whatsapp.chats(tid, q.trim()).then((r) => setItems(r.items), () => setItems([])), [tid, q]);
  useEffect(() => { const h = setTimeout(() => void load(), q ? 250 : 0); return () => clearTimeout(h); }, [load, q]);
  useEffect(() => { const h = setInterval(() => void load(), 20000); return () => clearInterval(h); }, [load]);
  return (
    <>
      <PageHead title="Chats" sub="Customer messages and your replies"><LinkBtn kind="secondary" href="/app/whatsapp/share">Share designs</LinkBtn><LinkBtn kind="secondary" href="/app/whatsapp/templates">Templates</LinkBtn><LinkBtn kind="secondary" href="/app/whatsapp">Overview</LinkBtn></PageHead>
      <div className={`ch-wrap${peer ? " open" : ""}`}>
        <aside className="ch-list" aria-label="Conversations">
          <input className="ch-search" type="search" placeholder="Search customer or number" aria-label="Search chats" value={q} onChange={(e) => setQ(e.target.value)} />
          {!items ? <SkelBlock lines={6} /> : items.length === 0 ? <Empty>{q ? "No chat matches." : "No chats yet. Customer replies will show up here."}</Empty> : (
            <ul>{items.map((c) => (
              <li key={c.peer}><Link href={`/app/whatsapp/chats?peer=${c.peer}`} className={`ch-row${c.peer === peer ? " on" : ""}`} onClick={(e) => { e.preventDefault(); router.push(`/app/whatsapp/chats?peer=${c.peer}`); setItems((l) => l?.map((x) => x.peer === c.peer ? { ...x, unread: 0 } : x) ?? l); }}>
                <span className="ch-name">{c.partyName ?? `+${c.peer}`}</span><span className="wl-when">{when(c.lastAt)}</span>
                <span className="ch-last">{c.lastDirection === "out" ? "You: " : ""}{preview(c)}</span>
                {c.unread > 0 && <span className="ch-unread" aria-label={`${c.unread} unread`}>{c.unread}</span>}
              </Link></li>))}</ul>)}
        </aside>
        <section className="ch-pane">
          <Link href="/app/whatsapp/chats" className="ch-back"><Ico n="chevron" size={16} />All chats</Link>
          {peer ? <Chat key={peer} peer={peer} tid={tid} /> : <Empty>Pick a chat to read and reply.</Empty>}
        </section>
      </div>
    </>
  );
}
export default function Page() { return <Suspense fallback={<SkelBlock lines={6} />}><Inbox /></Suspense>; }
