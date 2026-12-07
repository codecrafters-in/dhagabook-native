"use client";
import { Btn, Card, Chip, Input, PageHead } from "../../components/ds";
import { NotConnected, SaveBar, ToggleRow, usePref } from "./ui";

export function WhatsApp() {
  const p = usePref("whatsapp");
  if (!p.v) return <Card><p className="muted">Loading…</p></Card>;
  const v = p.v, off = !p.canEdit;
  return (
    <>
      <PageHead title="WhatsApp number" sub="Send invoices and reminders from your own number" crumbs={[{ href: "/app/settings", label: "Settings" }]} />
      <Card title="Connection" action={<Chip tone="grey">Not connected</Chip>}>
        <NotConnected>Not connected. Open WhatsApp on your phone, tap Linked devices, and scan the code once the link is set up. Save your number now.</NotConnected>
        <div className="set-g2"><Input label="WhatsApp number" placeholder="+91 98XXX XXXXX" value={v.number} disabled={off} onChange={(e) => p.patch({ number: e.target.value })} /><div style={{ alignSelf: "end" }}><Btn kind="soft" disabled title="Available once the WhatsApp link is set up">Show QR code</Btn></div></div>
      </Card>
      <Card title="When to send">
        <ToggleRow title="Send invoice when confirmed" on={v.sendOnConfirm} disabled={off} onChange={(x) => p.patch({ sendOnConfirm: x })} />
        <ToggleRow title="Remind before due date" sub={`${v.remindBeforeDays} days before`} on={v.remindBefore} disabled={off} onChange={(x) => p.patch({ remindBefore: x })} />
        <ToggleRow title="Remind when overdue" sub={`Every ${v.overdueEveryDays} days`} on={v.remindOverdue} disabled={off} onChange={(x) => p.patch({ remindOverdue: x })} />
        <ToggleRow title="Thank customer after payment" on={v.thankAfterPayment} disabled={off} onChange={(x) => p.patch({ thankAfterPayment: x })} />
      </Card>
      {!off && <SaveBar busy={p.busy} saved={p.saved} error={p.error} onSave={() => void p.save()} />}
    </>
  );
}
