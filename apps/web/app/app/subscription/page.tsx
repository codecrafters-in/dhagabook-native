"use client";
import { useEffect, useState } from "react";
import { teams } from "../../lib/api";
import { Card, Chip, Empty, Kpi, PageHead, Tbl } from "../../components/ds";
import { useSession } from "../session";

export default function Subscription() {
  const s = useSession();
  const [users, setUsers] = useState<number | null>(null);
  useEffect(() => { void teams.members(s.team.id).then((m) => setUsers(m.length)); }, [s.team.id]);
  return (
    <>
      <PageHead title="Plan and billing" sub="Managed by the Dhagabook team" />
      <div className="mkpis" style={{ marginBottom: 16 }}>
        <Kpi tone="green" label="Plan" value="Not set up" note="Plans are not available yet" />
        <Kpi tone="blue" label="Users" value={users ?? "…"} note="Current members of your team" />
        <Kpi tone="orange" label="Invoices this year" value="—" note="Not counted yet" />
      </div>
      <Card title="Invoices">
        <Tbl head={[{ label: "Date" }, { label: "For" }, { label: "Amount", right: true }, { label: "" }]} min={480}><tr><td colSpan={4}><Empty>No billing invoices yet.</Empty></td></tr></Tbl>
      </Card>
      <div style={{ height: 16 }} />
      <Card title="Need more?" sub="Add users, godowns or the online store by contacting your Dhagabook contact."><Chip tone="grey">Billing is not connected yet</Chip></Card>
    </>
  );
}
