"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { WhatsappHealth, WhatsappStatus } from "@dhagabook/shared";
import { whatsapp } from "../../lib/api";
import { Btn, Card, Chip, Empty, Kpi, LinkBtn, PageHead, SkelBlock } from "../../components/ds";
import { fmtDay } from "../../components/sales-bits";
import { Ticks, msgText } from "../../components/wa-bits";
import { useSession } from "../session";

export default function WhatsApp() {
  const s = useSession();
  const [st, setSt] = useState<WhatsappStatus | null>(null);
  useEffect(() => { void whatsapp.status(s.team.id).then(setSt, () => setSt({ connected: false, displayNumber: "", verifiedName: "", sentThisMonth: 0, receivedThisMonth: 0, webhook: null, recent: [] })); }, [s.team.id]);
  const [hl, setHl] = useState<WhatsappHealth | null>(null);
  const [msg, setMsg] = useState("");
  useEffect(() => { if (st?.connected) void whatsapp.health(s.team.id).then(setHl, () => setHl({ connected: true, quality: "UNKNOWN", tier: "", tierLabel: "Not known yet", perDay: null, error: "Could not read the number health. Try again later.", stats: { sent: 0, delivered: 0, read: 0, failed: 0, received: 0 }, failures: [] })); }, [st?.connected, s.team.id]);
  async function resend(id: string) {
    setMsg("");
    try { const r = await whatsapp.resendMessage(s.team.id, id); setMsg(r.error ? r.error : "Sent again."); setHl(await whatsapp.health(s.team.id)); } catch (e) { setMsg(e instanceof Error ? e.message : "Could not send"); }
  }
  return (
    <>
      <PageHead title="WhatsApp" sub="Send invoices and reminders from your own number">
        <LinkBtn kind="secondary" href="/app/settings/whatsapp">{st?.connected ? "Connection settings" : "Connect WhatsApp"}</LinkBtn>
      </PageHead>
      <div className="mkpis" style={{ marginBottom: 16 }}>
        <Kpi tone="green" label="Business number" value={st?.connected ? <Chip tone="green">Connected</Chip> : <Chip tone="grey">Not connected</Chip>} note={st?.connected ? `${st.displayNumber}${st.verifiedName ? `, ${st.verifiedName}` : ""}` : "Connect it under Settings, WhatsApp number"} />
        <Kpi tone="blue" label="Sent this month" value={String(st?.sentThisMonth ?? 0)} note={`${st?.receivedThisMonth ?? 0} received`} />
        <Kpi tone="purple" label="Failed" value={String(st?.recent.filter((m) => m.status === "failed").length ?? 0)} note="of the last 30" />
      </div>
      {st?.connected && (
        <ul className="wa-nav" aria-label="WhatsApp tools">
          {([["/app/whatsapp/chats", "Chats", "Read and reply to customers"], ["/app/whatsapp/templates", "Templates", "Approved messages for bills and offers"], ["/app/whatsapp/broadcast", "Broadcasts", "One message to many customers"], ["/app/whatsapp/share", "Share designs", "Photos with price, catalogue PDF"], ["/app/whatsapp/automation", "Automatic messages", "Bills, payments, reminders"]] as const).map(([h, t, d]) => (
            <li key={h}><Link href={h} className="wa-navc"><b>{t}</b><span>{d}</span></Link></li>))}
        </ul>)}
      {st?.connected && (
        <Card title="Number health">
          {!hl ? <SkelBlock lines={3} /> : (
            <>
              {hl.error && <p className="ch-err" role="alert">{hl.error}</p>}
              <div className="wa-health">
                <div><small>Quality</small><b><Chip tone={hl.quality === "GREEN" ? "green" : hl.quality === "YELLOW" ? "yellow" : hl.quality === "RED" ? "red" : "grey"}>{hl.quality === "GREEN" ? "Good" : hl.quality === "YELLOW" ? "Medium" : hl.quality === "RED" ? "Low" : "Not known"}</Chip></b></div>
                <div><small>You can message</small><b>{hl.tierLabel}</b></div>
                <div><small>Last 30 days</small><b>{hl.stats.sent} sent · {hl.stats.delivered} delivered · {hl.stats.read} read</b></div>
                <div><small>Received</small><b>{hl.stats.received}</b></div>
              </div>
              {hl.quality === "RED" && <p className="ch-err" role="alert">Many customers blocked or reported your messages. Slow down marketing messages, or Meta may limit this number.</p>}
              <h4 style={{ margin: "14px 0 6px" }}>Failed messages ({hl.failures.length})</h4>
              {msg && <p className="wa-ok" role="status">{msg}</p>}
              {hl.failures.length === 0 ? <p className="hint">Nothing failed in the last 30 days.</p> : (
                <ul className="wa-list" aria-label="Failed messages">
                  {hl.failures.map((f) => (
                    <li key={f.id}>
                      <span className="wl-name">{f.partyName ?? `+${f.peer}`}<small className="muted" style={{ fontWeight: 400 }}> {f.kind}</small></span>
                      <span className="wl-when">{fmtDay(f.at.slice(0, 10))}</span>
                      <span className="wl-msg">{f.body || f.kind}</span>
                      <span className="wl-tick">{f.canResend ? <Btn kind="secondary" onClick={() => void resend(f.id)}>Send again</Btn> : <Link href={`/app/whatsapp/chats?peer=${f.peer}`} style={{ textDecoration: "underline" }}>Open chat</Link>}</span>
                      <span className="wl-err">{f.error}</span>
                    </li>))}
                </ul>)}
            </>)}
        </Card>)}
      <Card title="Recent messages">
        {!st ? <SkelBlock lines={5} /> : st.recent.length === 0 ? <Empty>No messages yet. <Link href="/app/settings/whatsapp" style={{ textDecoration: "underline" }}>Send a test message</Link>.</Empty> : (
          <ul className="wa-list" aria-label="Recent messages">
            {st.recent.map((m) => (
              <li key={m.id} data-dir={m.direction}>
                <span className="wl-name">{m.partyName ?? `+${m.peer || m.to}`}{m.partyName && <small className="muted" style={{ fontWeight: 400 }}> +{m.peer || m.to}</small>}</span>
                <span className="wl-when">{fmtDay(m.at.slice(0, 10))}</span>
                <span className="wl-msg"><span className="dir" aria-hidden="true">{m.direction === "in" ? "← " : "→ "}</span>{msgText(m)}</span>
                <span className="wl-tick"><Ticks status={m.status} error={m.error} /></span>
                {m.error && <span className="wl-err">{m.error}</span>}
              </li>))}
          </ul>)}
      </Card>
    </>
  );
}
