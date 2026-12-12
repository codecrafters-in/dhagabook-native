"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { GSP_NOTE } from "@dhagabook/shared";
import { Card, Chip, Input, PageHead } from "../../components/ds";
import { useSession } from "../session";
import { sx } from "./api";
import { NotConnected } from "./ui";

/** e-Invoice and e-way are manual uploads for now: nothing to switch on here, so this page only says how it works and shows the GSTIN used. */
export function EInvoice() {
  const s = useSession();
  const [gstin, setGstin] = useState("");
  useEffect(() => { void sx.company(s.team.id).then((c) => setGstin(c.gstin)); }, [s.team.id]);
  return (
    <>
      <PageHead title="e-Invoice and e-way" sub="How e-invoice and e-way bill work today" crumbs={[{ href: "/app/settings", label: "Settings" }]} />
      <Card title="Manual upload" action={<Chip tone="grey">Not connected to the GST portal</Chip>}>
        <NotConnected>{GSP_NOTE}</NotConnected>
        <div className="set-g2"><Input label="Your GSTIN" value={gstin || "Add it in Company details"} readOnly /></div>
        <p className="sub" style={{ margin: 0 }}>Make the file on the <Link href="/app/e-invoice">e-Invoice</Link> page or the <Link href="/app/e-way-bill">e-Way bill</Link> page, upload it on the GST portal, then type back the IRN or the e-way bill number.</p>
      </Card>
    </>
  );
}
