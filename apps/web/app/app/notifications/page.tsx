"use client";
import { useState } from "react";
import { Btn, Card, Empty, PageHead, Pills } from "../../components/ds";

const TABS = [{ id: "all", label: "All" }, { id: "tax", label: "Tax papers" }, { id: "stock", label: "Stock" }, { id: "pay", label: "Payments" }, { id: "team", label: "Team" }];
export default function Notifications() {
  const [tab, setTab] = useState("all");
  return (
    <>
      <PageHead title="Notifications" sub="Everything that needs a look, newest first"><Btn kind="secondary" disabled>Mark all as read</Btn></PageHead>
      <div style={{ marginBottom: 16 }}><Pills items={TABS} value={tab} onChange={setTab} label="Filter" /></div>
      <Card><Empty>You are all caught up. Alerts will appear here once notifications are switched on.</Empty></Card>
    </>
  );
}
