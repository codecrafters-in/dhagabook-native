"use client";
import { whatsappLink, whatsappNumber } from "@dhagabook/shared";
import { Card, Chip, Input, PageHead } from "../../components/ds";
import { NotConnected, SaveBar, ToggleRow, usePref } from "./ui";

export function WhatsApp() {
  const p = usePref("whatsapp");
  if (!p.v) return <Card><p className="muted">Loading…</p></Card>;
  const v = p.v, off = !p.canEdit;
  return (
    <>
      <PageHead title="WhatsApp number" sub="Send invoices and reminders from your own number" crumbs={[{ href: "/app/settings", label: "Settings" }]} />
      <Card title="Connection" action={<Chip tone="grey">Not connected</Chip>}>
        <NotConnected>Automatic sending is not set up yet. Today every WhatsApp button (Share, Remind, Send to vendor) opens your own WhatsApp with the message already typed. You only press Send. Save your number, then press Send a test message to check it.</NotConnected>
        <div className="set-g2"><Input label="WhatsApp number" placeholder="+91 98XXX XXXXX" value={v.number} disabled={off} onChange={(e) => p.patch({ number: e.target.value })} hint={whatsappNumber(v.number) ? `Opens chat with +${whatsappNumber(v.number)}` : "Type the number with or without +91"} />
          <div style={{ alignSelf: "end" }}><a className="btn soft" target="_blank" rel="noreferrer" aria-disabled={!whatsappNumber(v.number)} href={whatsappNumber(v.number) ? whatsappLink(v.number, "Test message from Dhagabook. WhatsApp is working.") : undefined}>Send a test message</a></div></div>
      </Card>
      <Card title="When to send">
        <p className="muted" style={{ margin: "0 0 8px" }}>These choices are saved and will apply once automatic sending is set up.</p>
        <ToggleRow title="Send invoice when confirmed" on={v.sendOnConfirm} disabled={off} onChange={(x) => p.patch({ sendOnConfirm: x })} />
        <ToggleRow title="Remind before due date" sub={`${v.remindBeforeDays} days before`} on={v.remindBefore} disabled={off} onChange={(x) => p.patch({ remindBefore: x })} />
        <ToggleRow title="Remind when overdue" sub={`Every ${v.overdueEveryDays} days`} on={v.remindOverdue} disabled={off} onChange={(x) => p.patch({ remindOverdue: x })} />
        <ToggleRow title="Thank customer after payment" on={v.thankAfterPayment} disabled={off} onChange={(x) => p.patch({ thankAfterPayment: x })} />
      </Card>
      {!off && <SaveBar busy={p.busy} saved={p.saved} error={p.error} onSave={() => void p.save()} />}
    </>
  );
}
