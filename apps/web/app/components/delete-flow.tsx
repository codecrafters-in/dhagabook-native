"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { DeleteBlocker } from "@dhagabook/shared";
import { ApiError } from "../lib/api";
import { Btn } from "./ds";
import { Modal } from "./acct-ui";

const msg = (e: unknown) => (e instanceof ApiError ? e.message : "Could not reach the server. Try again.");

/** "Do these first": the things in the way, in the order to clear them, each with a link to the page where it is done. */
export function Blockers({ list, title = "Clear these first" }: { list: DeleteBlocker[]; title?: string }) {
  if (list.length === 0) return null;
  return (
    <div className="warnbox" role="alert"><b>{title}</b>
      <ol style={{ margin: "6px 0 0", paddingInlineStart: 20 }}>{list.map((b, i) => <li key={`${b.href}-${i}`}>{b.text} <Link href={b.href}>Open</Link></li>)}</ol>
    </div>
  );
}

/** Many at once: each one is checked first. Those that are free are deleted; for the others you see what is in the way. */
export function BulkDelete({ title, noun, items, check, remove, needReason, hint, onClose, onDone }: {
  title: string; noun: string; items: { id: string; name: string }[]; hint?: string;
  /** What is in the way of each one; leave it out when nothing can be. */
  check?: (id: string) => Promise<DeleteBlocker[]>; remove: (id: string, reason: string) => Promise<void>; needReason?: boolean;
  onClose: () => void; onDone: () => void;
}) {
  const [phase, setPhase] = useState<"checking" | "review" | "working" | "result">("checking");
  const [res, setRes] = useState<{ id: string; name: string; blockers: DeleteBlocker[] }[]>([]);
  const [reason, setReason] = useState(""), [failed, setFailed] = useState<{ name: string; why: string }[]>([]), [done, setDone] = useState(0);
  const ran = useRef(false);
  useEffect(() => {
    if (ran.current) return; ran.current = true;
    void (async () => {
      const out: typeof res = [];
      for (let i = 0; i < items.length; i += 4) {
        const part = items.slice(i, i + 4);
        out.push(...await Promise.all(part.map(async (it) => ({ ...it, blockers: !check ? [] : await check(it.id).catch((e) => [{ text: msg(e), href: "" }]) }))));
      }
      setRes(out); setPhase("review");
    })();
  }, [items, check]);
  const ok = res.filter((r) => r.blockers.length === 0), blocked = res.filter((r) => r.blockers.length > 0);
  async function go() {
    setPhase("working"); const bad: { name: string; why: string }[] = []; let n = 0;
    for (const r of ok) { try { await remove(r.id, reason.trim()); n++; } catch (e) { bad.push({ name: r.name, why: msg(e) }); } }
    setDone(n); setFailed(bad); setPhase("result");
  }
  const close = () => { if (phase === "result") onDone(); onClose(); };
  return (
    <Modal title={title} onClose={close} footer={phase === "result"
      ? <Btn onClick={close}>Close</Btn>
      : <><Btn kind="secondary" onClick={onClose}>Go back</Btn><Btn kind="danger" busy={phase === "working"} disabled={phase !== "review" || ok.length === 0 || (!!needReason && reason.trim().length < 3)} onClick={() => void go()}>{ok.length ? `Delete ${ok.length} ${ok.length === 1 ? noun : `${noun}s`}` : "Nothing to delete"}</Btn></>}>
      {phase === "checking" && <p style={{ margin: 0 }} aria-busy="true">Checking {items.length} {items.length === 1 ? noun : `${noun}s`}…</p>}
      {(phase === "review" || phase === "working") && <>
        <p style={{ margin: 0 }}>{check && <><b>{ok.length}</b> can be deleted now{blocked.length ? <>, <b>{blocked.length}</b> cannot yet.</> : "."} </>}{hint}</p>
        {blocked.length > 0 && <div className="warnbox" role="alert"><b>These need something done first</b>
          <ul style={{ margin: "6px 0 0", paddingInlineStart: 20 }}>{blocked.slice(0, 8).map((r) => <li key={r.id}><b>{r.name}</b>: {r.blockers[0]!.text}{r.blockers.length > 1 ? ` (and ${r.blockers.length - 1} more)` : ""} {r.blockers[0]!.href && <Link href={r.blockers[0]!.href}>Open</Link>}</li>)}{blocked.length > 8 && <li>and {blocked.length - 8} more</li>}</ul></div>}
        {ok.length > 0 && needReason && <label className="fld">Reason<span className="box"><input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} aria-label="Reason" /></span><span className="hint">One reason is saved for all of them.</span></label>}
      </>}
      {phase === "result" && <>
        <p style={{ margin: 0 }}><b>{done}</b> {check ? "deleted" : "moved to the Archive"}{failed.length ? `, ${failed.length} could not be deleted:` : "."}</p>
        {failed.length > 0 && <ul style={{ margin: "6px 0 0", paddingInlineStart: 20 }}>{failed.map((f) => <li key={f.name}><b>{f.name}</b>: {f.why}</li>)}</ul>}
      </>}
    </Modal>
  );
}
