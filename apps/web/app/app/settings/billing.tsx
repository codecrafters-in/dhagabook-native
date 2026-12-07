"use client";
import { Card, PageHead } from "../../components/ds";
import { NotConnected } from "./ui";

export function Billing() {
  return (
    <>
      <PageHead title="Plan and billing" sub="Your Dhagabook plan and invoices" crumbs={[{ href: "/app/settings", label: "Settings" }]} />
      <Card title="Plan"><NotConnected>Plan and billing is managed by the Dhagabook team for now. Contact support from the Settings page for changes.</NotConnected></Card>
    </>
  );
}
