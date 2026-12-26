"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ArchivePage, ArchiveRow } from "@dhagabook/shared";
import { ApiError, archive } from "../lib/api";
import { archivePath, PAPER_NOTE, paperKinds } from "../lib/archive-words";
import { useSession } from "../app/session";
import { Modal } from "./acct-ui";
import { Btn, Empty, ListSkel, Tbl } from "./ds";
import { Photo } from "./photo";
import { useDebounced } from "./use-debounced";

const day = (at: string) => new Date(at).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric" });
const why = (e: unknown) => (e instanceof ApiError ? e.message : "Could not reach the server. Try again.");

export interface ArchiveView { on: boolean; toggle: () => void; /** Kinds shown, such as "invoice,sales_draft". */ kinds: string; /** Something came back or left: the list behind it loads again. */ changed: () => void }
/** The "Archived" filter of a list. While it is on, the page shows <ArchiveRows> in place of its rows. The choice is in the address, so Back returns to it. */
export function useArchive(kinds: string, reload: () => unknown): ArchiveView {
  const [on, setOn] = useState(false), again = useRef(reload); again.current = reload;
  useEffect(() => { if (new URLSearchParams(window.location.search).get("show") === "archived") setOn(true); }, []);
  const toggle = useCallback(() => setOn((o) => {
    const u = new URL(window.location.href); if (o) u.searchParams.delete("show"); else u.searchParams.set("show", "archived");
    window.history.replaceState(window.history.state, "", u); return !o;
  }), []);
  return { on, toggle, kinds, changed: useCallback(() => void again.current(), []) };
}

export function ArchiveToggle({ a }: { a: ArchiveView }) {
  return <button type="button" className="tbtn" aria-pressed={a.on} data-on={a.on ? "1" : undefined} onClick={a.toggle}>{a.on ? "Archived ✕" : "Archived"}</button>;
}

/** What is in the Archive, newest first, each with Restore and, when nothing depends on it, Delete for good. */
export function ArchiveRows({ a, q = "", onData }: { a: Pick<ArchiveView, "kinds" | "changed">; q?: string; onData?: (d: ArchivePage) => void }) {
  const tid = useSession().team.id, dq = useDebounced(q.trim(), 300), { kinds, changed } = a;
  const [d, setD] = useState<ArchivePage | null>(null), [gone, setGone] = useState<ArchiveRow | null>(null), [busy, setBusy] = useState(""), [msg, setMsg] = useState<{ text: string; bad?: boolean }>();
  const tell = useRef(onData); tell.current = onData;
  const latest = useRef(0);
  const load = useCallback(async () => {
    const mine = ++latest.current;
    try { const p = await archive.list(tid, dq, kinds); if (mine !== latest.current) return; setD(p); tell.current?.(p); }
    catch (e) { if (mine === latest.current) { setMsg({ text: why(e), bad: true }); setD({ items: [], kinds: [] }); } }
  }, [tid, dq, kinds]);
  useEffect(() => { void load(); }, [load]);
  const act = async (r: ArchiveRow, fn: () => Promise<unknown>, ok: string) => {
    setBusy(r.id); setMsg(undefined);
    try { await fn(); setMsg({ text: ok }); setGone(null); await load(); changed(); } catch (e) { setMsg({ text: why(e), bad: true }); setGone(null); } finally { setBusy(""); }
  };
  return (
    <>
      {paperKinds(kinds) && <p className="sub" style={{ margin: 0 }}>{PAPER_NOTE}</p>}
      {msg && <p className={msg.bad ? "err" : "ok"} role={msg.bad ? "alert" : "status"}>{msg.text}</p>}
      {!d ? <ListSkel cols={[30, 20, 25, 25]} /> : d.items.length === 0 ? <div className="card"><Empty icon="box">{dq || !!kinds ? (dq ? "Nothing found." : "Nothing is archived here.") : "The Archive is empty. Things you delete will show here."}</Empty></div> : (
        <Tbl cards min={760} head={[{ label: "Name" }, { label: "What" }, { label: "Details" }, { label: "Archived" }, { label: <span className="sr">Actions</span>, w: 260 }]}>
          {d.items.map((r) => { const to = archivePath(r.kind, r.id); return (
            <tr key={`${r.kind}${r.id}`}>
              <td className="b"><span className="cellp">{r.kind === "product" && <span className="thumb"><Photo src={r.thumbUrl ?? null} lqip={null} alt="" /></span>}{to ? <Link href={to}>{r.title}</Link> : r.title}</span></td>
              <td>{r.type}</td><td>{r.detail || "–"}</td><td>{r.at ? `${day(r.at)}${r.by ? ` by ${r.by}` : ""}` : "–"}</td>
              <td className="r"><span style={{ display: "inline-flex", flexWrap: "wrap", gap: 8, justifyContent: "flex-end" }}>
                {r.canRestore && <Btn kind="secondary" className="sm" aria-label={`Restore ${r.title}`} busy={busy === r.id && !gone} disabled={!!busy} onClick={() => void act(r, () => archive.restore(tid, r.kind, r.id), `${r.title} is back.`)}>Restore</Btn>}
                {r.canRemove && <Btn kind="danger" className="sm" aria-label={`Delete for good: ${r.title}`} disabled={!!busy} onClick={() => { setMsg(undefined); setGone(r); }}>Delete for good</Btn>}
              </span></td>
            </tr>); })}
        </Tbl>)}
      {(d?.items.length ?? 0) >= 300 && <p className="sub">Showing the newest 300. Search to find older ones.</p>}
      {gone && <Modal title={`Delete ${gone.title} for good?`} onClose={() => setGone(null)} footer={<><Btn kind="secondary" onClick={() => setGone(null)}>Keep it</Btn><Btn kind="danger" busy={busy === gone.id} onClick={() => void act(gone, () => archive.remove(tid, gone.kind, gone.id), `${gone.title} is deleted for good.`)}>Delete for good</Btn></>}>
        <p style={{ margin: 0 }}>It cannot be brought back. Bills that already have it keep showing its name.</p>
      </Modal>}
    </>
  );
}

/** For pages that are not one plain list: the button, and what is in the Archive under it. */
export function ArchiveFold({ kinds, reload }: { kinds: string; reload: () => unknown }) {
  const a = useArchive(kinds, reload);
  return <div style={{ display: "grid", gap: 10, justifyItems: "stretch" }}><span><ArchiveToggle a={a} /></span>{a.on && <ArchiveRows a={a} />}</div>;
}

/** On an archived bill, payment or challan: says so, with Restore. */
export function ArchivedNote({ kind, id, show, canEdit, onBack }: { kind: string; id: string; show?: boolean; canEdit: boolean; onBack: () => unknown }) {
  const tid = useSession().team.id, [err, setErr] = useState<string>();
  if (!show) return null;
  return <p className="muted" role="status">This is archived: hidden from the list, still counted. {canEdit && <button type="button" className="lnk" onClick={() => void archive.restore(tid, kind, id).then(onBack, (e) => setErr(why(e)))}>Restore</button>}{err && <span className="err"> {err}</span>}</p>;
}

/** The Archive action of a row menu. */
export function putAway(tid: string, kind: string, id: string, done: () => unknown): void { void archive.put(tid, kind, id).then(done, (e) => window.alert(why(e))); }
