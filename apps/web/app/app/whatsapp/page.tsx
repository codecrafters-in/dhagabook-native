"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { WhatsappStatus } from "@dhagabook/shared";
import { whatsapp } from "../../lib/api";
import { Card, Chip, Empty, Kpi, LinkBtn, PageHead, SkelBlock } from "../../components/ds";
import { fmtDay } from "../../components/sales-bits";
import { Ticks, msgText } from "../../components/wa-bits";
import { useSession } from "../session";

export default function WhatsApp() {
  const s = useSession();
  const [st, setSt] = useState<WhatsappStatus | null>(null);
  useEffect(() => { void whatsapp.status(s.team.id).then(setSt, () => setSt({ connected: false, displayNumber: "", verifiedName: "", sentThisMonth: 0, receivedThisMonth: 0, webhook: null, recent: [] })); }, [s.team.id]);
  return (
    <>
      <PageHead title="WhatsApp" sub="Send invoices and reminders from your own number">
        {st?.connected && <LinkBtn href="/app/whatsapp/chats">Chats</LinkBtn>}
        {st?.connected && <LinkBtn kind="secondary" href="/app/whatsapp/templates">Templates</LinkBtn>}
        {st?.connected && <LinkBtn kind="secondary" href="/app/whatsapp/broadcast">Broadcasts</LinkBtn>}
        {st?.connected && <LinkBtn kind="secondary" href="/app/whatsapp/share">Share designs</LinkBtn>}
        {st?.connected && <LinkBtn kind="secondary" href="/app/whatsapp/automation">Automatic messages</LinkBtn>}
        <LinkBtn kind="secondary" href="/app/settings/whatsapp">{st?.connected ? "Connection settings" : "Connect WhatsApp"}</LinkBtn>
      </PageHead>
      <div className="mkpis" style={{ marginBottom: 16 }}>
        <Kpi tone="green" label="Business number" value={st?.connected ? <Chip tone="green">Connected</Chip> : <Chip tone="grey">Not connected</Chip>} note={st?.connected ? `${st.displayNumber}${st.verifiedName ? `, ${st.verifiedName}` : ""}` : "Connect it under Settings, WhatsApp number"} />
        <Kpi tone="blue" label="Sent this month" value={String(st?.sentThisMonth ?? 0)} note={`${st?.receivedThisMonth ?? 0} received`} />
        <Kpi tone="purple" label="Failed" value={String(st?.recent.filter((m) => m.status === "failed").length ?? 0)} note="of the last 30" />
      </div>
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
