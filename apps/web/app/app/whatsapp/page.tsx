"use client";
import { Btn, Card, Chip, Empty, Kpi, PageHead, Tbl } from "../../components/ds";

export default function WhatsApp() {
  return (
    <>
      <PageHead title="WhatsApp" sub="Send invoices and reminders from your own number"><Btn icon="plus" disabled>New template</Btn></PageHead>
      <div className="mkpis" style={{ marginBottom: 16 }}>
        <Kpi tone="green" label="Business number" value={<Chip tone="grey">Not connected</Chip>} note="WhatsApp sending is not set up yet" />
        <Kpi tone="blue" label="Sent this month" value="0" note="invoices, reminders" />
        <Kpi tone="purple" label="Read" value="—" note="of messages" />
      </div>
      <Card title="Templates"><Empty>No templates yet. They appear here once WhatsApp is connected.</Empty></Card>
      <div style={{ height: 16 }} />
      <Card title="Recent messages">
        <Tbl head={[{ label: "To" }, { label: "Message" }, { label: "Status" }]} min={480}><tr><td colSpan={3}><Empty>No messages sent yet.</Empty></td></tr></Tbl>
      </Card>
    </>
  );
}
