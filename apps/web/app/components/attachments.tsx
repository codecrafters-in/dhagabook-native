"use client";
import { useCallback, useEffect, useState } from "react";
import { ApiError, attachments, type AttachKind } from "../lib/api";
import { Btn, Card } from "./ds";

type Data = Awaited<ReturnType<typeof attachments.list>>;
const MAX = 2 * 1024 * 1024;

function toBase64(f: File): Promise<string> {
  return new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1] ?? ""); r.onerror = () => no(new Error("read")); r.readAsDataURL(f); });
}

/** Photos, PDFs and internal notes on any record (up to 5 files of 2 MB). `canEdit` hides the add and remove buttons. */
export function Attachments({ tid, kind, entityId, canEdit = true, title = "Files and notes" }: { tid: string; kind: AttachKind; entityId: string; canEdit?: boolean; title?: string }) {
  const [d, setD] = useState<Data | null>(null), [err, setErr] = useState<string>(), [busy, setBusy] = useState(false), [note, setNote] = useState("");
  const load = useCallback(() => { void attachments.list(tid, kind, entityId).then(setD, () => setD({ files: [], notes: [] })); }, [tid, kind, entityId]);
  useEffect(load, [load]);
  const run = async (fn: () => Promise<unknown>) => { setBusy(true); setErr(undefined); try { await fn(); load(); } catch (e) { setErr(e instanceof ApiError ? e.message : "Could not save. Try again."); } finally { setBusy(false); } };
  async function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]; e.target.value = ""; if (!f) return;
    if (f.size > MAX) { setErr("The file must be 2 MB or smaller. Take a smaller photo or a PDF."); return; }
    await run(async () => attachments.add(tid, { kind, entityId, name: f.name.slice(0, 120), mime: f.type, data: await toBase64(f) }));
  }
  async function open(id: string) {
    try {
      const f = await attachments.file(tid, id);
      const bytes = Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0));
      window.open(URL.createObjectURL(new Blob([bytes], { type: f.mime })), "_blank", "noopener");
    } catch { setErr("Could not open the file."); }
  }
  if (!d) return null;
  if (!canEdit && d.files.length === 0 && d.notes.length === 0) return null;
  return (
    <Card title={title} sub="Only your team sees these. Notes and files are not sent to the customer.">
      {d.files.length > 0 && <div className="sl-rows">{d.files.map((f) => (
        <div className="tr" key={f.id}><span><button type="button" className="lnk" onClick={() => void open(f.id)}>{f.name}</button><small className="sub" style={{ display: "block" }}>{(f.size / 1024).toFixed(0)} KB · {f.who ?? "—"} · {new Date(f.at).toLocaleDateString("en-IN")}</small></span>
          {canEdit && <Btn kind="secondary" disabled={busy} onClick={() => void run(() => attachments.remove(tid, f.id))}>Remove</Btn>}</div>))}</div>}
      {canEdit && d.files.length < 5 && <label className="btn secondary" style={{ display: "inline-block", marginTop: 8 }}>Add photo or PDF<input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" capture={undefined} hidden disabled={busy} onChange={(e) => void pick(e)} /></label>}
      {d.notes.length > 0 && <div className="sl-rows" style={{ marginTop: 10 }}>{d.notes.map((n) => (
        <div className="tr" key={n.id}><span>{n.body}<small className="sub" style={{ display: "block" }}>{n.who ?? "—"} · {new Date(n.at).toLocaleString("en-IN")}</small></span>
          {canEdit && <Btn kind="secondary" disabled={busy} onClick={() => void run(() => attachments.removeNote(tid, n.id))}>Delete</Btn>}</div>))}</div>}
      {canEdit && <form style={{ display: "flex", gap: 8, marginTop: 10 }} onSubmit={(e) => { e.preventDefault(); if (note.trim()) void run(async () => { await attachments.addNote(tid, { kind, entityId, body: note.trim() }); setNote(""); }); }}>
        <input className="inp" style={{ flex: 1 }} placeholder="Add a private note" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
        <Btn type="submit" kind="secondary" disabled={busy || !note.trim()}>Add note</Btn></form>}
      {err && <p className="err" role="alert">{err}</p>}
    </Card>
  );
}
