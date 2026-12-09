"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { WhatsappStatus } from "@dhagabook/shared";
import { whatsapp } from "../../lib/api";
import { Card, Chip, Empty, Kpi, LinkBtn, PageHead, Tbl } from "../../components/ds";
import { fmtDay } from "../../components/sales-bits";
import { useSession } from "../session";

export default function WhatsApp() {
  const s = useSession();
  const [st, setSt] = useState<WhatsappStatus | null>(null);
  useEffect(() => { void whatsapp.status(s.team.id).then(setSt, () => setSt({ connected: false, displayNumber: "", verifiedName: "", sentThisMonth: 0, recent: [] })); }, [s.team.id]);
  return (
    <>
      <PageHead title="WhatsApp" sub="Send invoices and reminders from your own number">
        <LinkBtn kind="secondary" href="/app/settings/whatsapp">{st?.connected ? "Connection settings" : "Connect WhatsApp"}</LinkBtn>
      </PageHead>
      <div className="mkpis" style={{ marginBottom: 16 }}>
        <Kpi tone="green" label="Business number" value={st?.connected ? <Chip tone="green">Connected</Chip> : <Chip tone="grey">Not connected</Chip>} note={st?.connected ? `${st.displayNumber}${st.verifiedName ? `, ${st.verifiedName}` : ""}` : "Connect it under Settings, WhatsApp number"} />
        <Kpi tone="blue" label="Sent this month" value={String(st?.sentThisMonth ?? 0)} note="messages and PDFs" />
        <Kpi tone="purple" label="Failed" value={String(st?.recent.filter((m) => m.status === "failed").length ?? 0)} note="of the last 30" />
      </div>
      <Card title="Recent messages">
        <Tbl head={[{ label: "To" }, { label: "Message" }, { label: "When" }, { label: "Status" }]} min={560}>
          {!st ? <tr><td colSpan={4}><Empty>Loading…</Empty></td></tr> : st.recent.length === 0 ? <tr><td colSpan={4}><Empty>No messages sent yet. <Link href="/app/settings/whatsapp" style={{ textDecoration: "underline" }}>Send a test message</Link>.</Empty></td></tr>
            : st.recent.map((m) => <tr key={m.id}><td>+{m.to}</td><td>{m.kind === "test" ? "Test message" : m.kind === "document" ? `PDF: ${m.body}` : m.body}</td><td>{fmtDay(m.at.slice(0, 10))}</td><td>{m.status === "sent" ? <Chip tone="green">Sent</Chip> : <Chip tone="red">Failed</Chip>}{m.error && <small className="muted" style={{ display: "block" }}>{m.error}</small>}</td></tr>)}
        </Tbl>
      </Card>
    </>
  );
}
