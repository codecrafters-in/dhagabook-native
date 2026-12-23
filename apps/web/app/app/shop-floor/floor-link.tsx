"use client";
import { useState } from "react";
import { Btn } from "../../components/ds";
import { production } from "../../lib/ext-api";
import { useSession } from "../session";
import { Err, errMsg, useLoad } from "../_ext/ui";

/** The link to the workers' own page, at the top of the shop floor. Only an owner or manager sees this. */
export function FloorBar() {
  const s = useSession(), { data, reload, error } = useLoad(() => production.floorLink(s.team.id), [s.team.id]);
  const [err, setErr] = useState<string>(), [copied, setCopied] = useState(false), [busy, setBusy] = useState(false);
  const url = data?.key ? `${window.location.origin}/floor/${data.key}` : "";
  const run = async (fn: () => Promise<unknown>) => { setBusy(true); setErr(undefined); try { await fn(); await reload(); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); } };
  const make = () => { if (!url || window.confirm("Make a new link? The old one stops at once, and your workers need the new one.")) void run(() => production.newFloorLink(s.team.id)); };
  const stop = () => { if (window.confirm("Stop the link? Your workers cannot open their page until you make a new one.")) void run(() => production.stopFloorLink(s.team.id)); };
  const copy = async () => { try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { setErr("Copy failed. Select the link and copy it by hand."); } };
  if (!data) return <Err>{error}</Err>;
  return (
    <section className="sf-me sf-link" aria-label="Worker page">
      <span><b>Worker page</b>
        <span className="sub">{url ? "Send this link to your workers. They enter their PIN, see only their own work, and start and finish it there." : "Your workers start and finish their work on their own page. They see no customers, vendors or prices. Make its link first."}</span>
        {url && <code>{url}</code>}
        {url && <span className="sub">Do not sign in to your own account on a phone or tablet that workers use.</span>}
      </span>
      <div className="sf-btns">{url ? <><Btn onClick={() => void copy()}>{copied ? "Copied" : "Copy link"}</Btn><Btn kind="secondary" busy={busy} onClick={make}>New link</Btn><Btn kind="secondary" disabled={busy} onClick={stop}>Stop</Btn></> : <Btn busy={busy} onClick={make}>Make the link</Btn>}</div>
      <Err>{err}</Err>
    </section>
  );
}
