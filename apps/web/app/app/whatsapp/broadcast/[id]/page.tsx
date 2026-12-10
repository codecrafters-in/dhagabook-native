"use client";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { WhatsappBroadcastDetail } from "@dhagabook/shared";
import { whatsapp } from "../../../../lib/api";
import { Btn, Card, Chip, Empty, LinkBtn, PageHead, SkelBlock } from "../../../../components/ds";
import { BC_LABEL, BC_TONE, CountsBar } from "../../../../components/wa-broadcast";
import { useSession } from "../../../session";

const ST_TONE = { queued: "yellow", sent: "grey", delivered: "green", read: "blue", failed: "red", skipped: "grey" } as const;
const ST_LABEL = { queued: "Waiting", sent: "Sent", delivered: "Delivered", read: "Read", failed: "Failed", skipped: "Skipped" } as const;
const TABS = [["", "All"], ["failed", "Failed"], ["skipped", "Skipped"], ["read", "Read"], ["delivered", "Delivered"], ["queued", "Waiting"]] as const;

export default function BroadcastView() {
  const tid = useSession().team.id, id = String(useParams().id);
  const [b, setB] = useState<WhatsappBroadcastDetail | null>(null);
  const [tab, setTab] = useState("");
  const [when, setWhen] = useState("");
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const running = useRef(false);
  const load = useCallback((s = tab) => whatsapp.broadcast(tid, id, s).then(setB, () => setErr("Could not load this broadcast")), [tid, id, tab]);
  useEffect(() => { void load(); }, [load]);
  // While sending, keep asking for the next batch: that is the progress bar
  useEffect(() => {
    if (b?.status !== "sending" || running.current) return;
    running.current = true;
    void whatsapp.continueBroadcast(tid, id).then((x) => { running.current = false; setB((o) => o ? { ...x, items: tab ? o.items : x.items } : x); void load(); }, (e) => { running.current = false; setErr(e instanceof Error ? e.message : "Stopped"); });
  }, [b, tid, id, tab, load]);
  async function act(k: string, fn: () => Promise<WhatsappBroadcastDetail>) { setBusy(k); setErr(""); try { setB(await fn()); } catch (e) { setErr(e instanceof Error ? e.message : "Something went wrong"); } finally { setBusy(""); } }
  if (!b) return err ? <Empty>{err}</Empty> : <SkelBlock lines={6} />;
  const done = b.counts.sent + b.counts.delivered + b.counts.read + b.counts.failed;
  const todo = done + b.counts.queued;
  return (
    <>
      <PageHead crumbs={[{ href: "/app/whatsapp", label: "WhatsApp" }, { href: "/app/whatsapp/broadcast", label: "Broadcasts" }, { label: b.name }]} title={b.name} sub={`Template ${b.templateName}`}><Chip tone={BC_TONE[b.status]}>{BC_LABEL[b.status]}</Chip><LinkBtn kind="secondary" href="/app/whatsapp/broadcast">All broadcasts</LinkBtn></PageHead>
      {err && <p className="ch-err" role="alert">{err}</p>}
      <Card title={b.status === "sending" ? `Sending… ${done} of ${todo}` : b.status === "scheduled" ? `Scheduled for ${new Date(b.scheduledAt!).toLocaleString("en-IN")}` : "Result"}>
        <CountsBar c={b.counts} total={b.total} />
        {b.status === "sending" && <progress className="bc-prog" value={done} max={Math.max(1, todo)} aria-label="Sending progress" />}
        <div className="wa-actions">
          {b.status === "draft" && <>
            <Btn busy={busy === "now"} onClick={() => void act("now", () => whatsapp.sendBroadcast(tid, id, null))}>Send to {b.counts.queued} now</Btn>
            <label className="bc-when">or at <input type="datetime-local" aria-label="Send at" value={when} onChange={(e) => setWhen(e.target.value)} /></label>
            <Btn kind="secondary" busy={busy === "later"} disabled={!when} onClick={() => void act("later", () => whatsapp.sendBroadcast(tid, id, new Date(when).toISOString()))}>Schedule</Btn>
          </>}
          {(b.status === "draft" || b.status === "scheduled" || b.status === "sending") && <Btn kind="secondary" busy={busy === "cancel"} onClick={() => void act("cancel", () => whatsapp.cancelBroadcast(tid, id))}>Cancel broadcast</Btn>}
          {b.counts.failed > 0 && b.status !== "draft" && b.status !== "scheduled" && b.status !== "cancelled" && <Btn busy={busy === "resend"} onClick={() => void act("resend", () => whatsapp.resendFailed(tid, id))}>Resend {b.counts.failed} failed</Btn>}
        </div>
        {b.status === "draft" && <p className="hint">Customers who opted out or have no phone number are skipped. A scheduled broadcast goes out when the daily job runs after the chosen time, or when you open this page.</p>}
      </Card>
      <Card title="Customers">
        <div className="bc-tabs" role="tablist">{TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => { setTab(k); void load(k); }}>{l}</button>)}</div>
        {b.items.length === 0 ? <Empty>No customers in this group.</Empty> : (
          <ul className="wa-list" aria-label="Recipients">
            {b.items.map((i) => (
              <li key={i.id}>
                <span className="wl-name">{i.partyName}<small className="muted" style={{ fontWeight: 400 }}> +{i.peer}</small></span>
                <span className="wl-when"><Chip tone={ST_TONE[i.status]}>{ST_LABEL[i.status]}</Chip></span>
                {i.error && <span className="wl-err">{i.error}</span>}
              </li>))}
          </ul>)}
        {b.moreItems && <p className="hint">Showing the first 100. Use the tabs to narrow down.</p>}
      </Card>
    </>
  );
}
