"use client";
import { useEffect, useState } from "react";
import { Btn, Card, Chip, Input, PageHead, SkelBlock } from "../../components/ds";
import { useSession } from "../session";
import { sx } from "./api";
import { NotConnected, SaveBar, ToggleRow, usePref } from "./ui";

export function EInvoice() {
  const s = useSession();
  const p = usePref("einvoice");
  const [gstin, setGstin] = useState("");
  useEffect(() => { void sx.company(s.team.id).then((c) => setGstin(c.gstin)); }, [s.team.id]);
  if (!p.v) return <Card><SkelBlock /></Card>;
  const v = p.v, off = !p.canEdit;
  return (
    <>
      <PageHead title="e-Invoice and e-way" sub="e-Invoice connection and e-way bill rules" crumbs={[{ href: "/app/settings", label: "Settings" }]} />
      <Card title="GST portal connection" action={<Chip tone="grey">Not connected</Chip>}>
        <NotConnected>Not connected. Your GST portal login is set up by the Dhagabook team. Save your portal user now; the rules below apply once the connection is live.</NotConnected>
        <div className="set-g3">
          <Input label="GSTIN" value={gstin || "Add it in Company details"} readOnly />
          <Input label="Portal user" value={v.portalUser} disabled={off} onChange={(e) => p.patch({ portalUser: e.target.value })} />
          <Input label="Last checked" value="Never" readOnly />
        </div>
        <div><Btn kind="soft" disabled title="Available once the GST portal connection is set up">Test connection</Btn></div>
      </Card>
      <Card title="Rules">
        <ToggleRow title="Create e-invoice when invoice is confirmed" sub="Skips the pending list" on={v.autoCreate} disabled={off} onChange={(x) => p.patch({ autoCreate: x })} />
        <ToggleRow title="Create e-way bill for goods above ₹50,000" sub="Part A is prepared here; you make the bill on the e-way bill portal and save its number back" on={v.ewayAbove50k} disabled={off} onChange={(x) => p.patch({ ewayAbove50k: x })} />
        <ToggleRow title="Print QR code on invoice" on={v.printQr} disabled={off} onChange={(x) => p.patch({ printQr: x })} />
      </Card>
      {!off && <SaveBar busy={p.busy} saved={p.saved} error={p.error} onSave={() => void p.save()} />}
    </>
  );
}
