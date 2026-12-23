"use client";
import { useState } from "react";
import type { StepFile } from "@dhagabook/shared";
import { Btn } from "../../components/ds";
import { attachments } from "../../lib/api";
import { useSession } from "../session";
import { Err, Modal, errMsg } from "./ui";

const MAX = 2 * 1024 * 1024, TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
const toBase64 = (f: File) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1] ?? ""); r.onerror = () => no(new Error("Could not read the file.")); r.readAsDataURL(f); });

/** The photos and PDFs of a step: tap to open; with `onFiles` they can be added and taken off. */
export function StepFiles({ files, onFiles, label = "Files" }: { files: StepFile[]; onFiles?: (f: StepFile[]) => void; label?: string }) {
  const s = useSession(), [err, setErr] = useState<string>(), [busy, setBusy] = useState(false), [show, setShow] = useState<{ name: string; mime: string; url: string }>();
  const pick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]; e.target.value = ""; if (!f) return;
    if (!TYPES.includes(f.type)) return setErr("Add a photo (JPG, PNG) or a PDF.");
    if (f.size > MAX) return setErr("The file must be 2 MB or smaller.");
    setBusy(true); setErr(undefined);
    const name = f.name.slice(0, 120);
    try { const r = await attachments.add(s.team.id, { kind: "step", entityId: crypto.randomUUID(), name, mime: f.type, data: await toBase64(f) }); onFiles?.([...files, { id: r.id, name, mime: f.type }]); } catch (x) { setErr(errMsg(x)); } finally { setBusy(false); }
  };
  const open = async (id: string) => {
    setErr(undefined);
    try {
      const f = await attachments.file(s.team.id, id), url = URL.createObjectURL(new Blob([Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0))], { type: f.mime }));
      // A photo shows here. A PDF opens in its own tab; when the browser stops that, there is a button for it.
      if (f.mime.startsWith("image/") || !window.open(url, "_blank")) setShow({ name: f.name, mime: f.mime, url });
    } catch (x) { setErr(errMsg(x)); }
  };
  if (!files.length && !onFiles) return null;
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="sf-files" role="group" aria-label={label}>
        {files.map((f) => <span key={f.id}><button type="button" className="lnk" onClick={() => void open(f.id)}>{f.name}</button>{onFiles && <button type="button" className="sf-x" aria-label={`Remove ${f.name}`} onClick={() => onFiles(files.filter((x) => x.id !== f.id))}>×</button>}</span>)}
        {onFiles && files.length < 5 && <label className="btn secondary">{busy ? "Adding…" : "Add photo or PDF"}<input type="file" accept={TYPES.join(",")} hidden disabled={busy} onChange={(e) => void pick(e)} /></label>}
      </div>
      <Err>{err}</Err>
      {show && <Modal title={show.name} onClose={() => setShow(undefined)} footer={<Btn onClick={() => setShow(undefined)}>Close</Btn>}>
        {show.mime.startsWith("image/") ? <img src={show.url} alt={show.name} style={{ maxWidth: "100%", height: "auto" }} /> : <a className="btn" href={show.url} target="_blank" rel="noreferrer">Open the PDF</a>}
      </Modal>}
    </div>
  );
}
