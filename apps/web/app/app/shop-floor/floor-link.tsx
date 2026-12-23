"use client";
import { useState } from "react";
import { Btn } from "../../components/ds";
import { production } from "../../lib/ext-api";
import { useSession } from "../session";
import { Err, Modal, errMsg, useLoad } from "../_ext/ui";

/** The link to the workers' own page. Only an owner or manager sees this. */
export function FloorLink({ onClose }: { onClose: () => void }) {
  const s = useSession(), { data, reload, error } = useLoad(() => production.floorLink(s.team.id), [s.team.id]);
  const [err, setErr] = useState<string>(), [copied, setCopied] = useState(false), [busy, setBusy] = useState(false);
  const url = data?.key ? `${window.location.origin}/floor/${data.key}` : "";
  const run = async (fn: () => Promise<unknown>) => { setBusy(true); setErr(undefined); try { await fn(); await reload(); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); } };
  const make = () => { if (!url || window.confirm("Make a new link? The old one stops at once, and your workers need the new one.")) void run(() => production.newFloorLink(s.team.id)); };
  const stop = () => { if (window.confirm("Stop the link? Your workers cannot open their page until you make a new one.")) void run(() => production.stopFloorLink(s.team.id)); };
  const copy = async () => { try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { setErr("Copy failed. Select the link and copy it by hand."); } };
  return (
    <Modal title="Worker page" onClose={onClose} footer={<Btn kind={url ? "primary" : "secondary"} onClick={onClose}>Close</Btn>}>
      <p style={{ margin: 0 }}>Open this link on your workers&apos; phones, or on the tablet of the shop floor. They choose their name, enter their PIN and see only their own work.</p>
      {data && (url ? <p style={{ margin: 0, wordBreak: "break-all" }}><code>{url}</code></p> : <p className="sub" style={{ margin: 0 }}>No link yet.</p>)}
      {data && <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {url ? <><Btn onClick={() => void copy()}>{copied ? "Copied" : "Copy link"}</Btn><Btn kind="secondary" busy={busy} onClick={make}>Make a new link</Btn><Btn kind="secondary" disabled={busy} onClick={stop}>Stop the link</Btn></> : <Btn busy={busy} onClick={make}>Make a link</Btn>}
      </div>}
      <p className="sub" style={{ margin: 0 }}>Do not sign in to your own account on a phone or tablet that workers use. Anyone with the link sees the names of your workers, so send it only to them.</p>
      <Err>{err ?? error}</Err>
    </Modal>
  );
}
