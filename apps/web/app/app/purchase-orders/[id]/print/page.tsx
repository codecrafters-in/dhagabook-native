"use client";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import type { Company, PartyDetail, PurchaseOrder } from "@dhagabook/shared";
import { parties, settings } from "../../../../lib/api";
import { purchaseOrders } from "../../../../lib/api-purchase";
import { Btn, SkelBlock } from "../../../../components/ds";
import { useSession } from "../../../session";
import { PoPaper } from "../../po-paper";

/** Print page: the browser's Print also saves a PDF. */
export default function PrintPurchaseOrder() {
  const { id } = useParams<{ id: string }>();
  const s = useSession();
  const [po, setPo] = useState<PurchaseOrder | null>(null), [co, setCo] = useState<Company | null>(null), [vendor, setVendor] = useState<PartyDetail | null>(null);
  useEffect(() => {
    void (async () => {
      const p = await purchaseOrders.get(s.team.id, id);
      setPo(p); setCo(await settings.company(s.team.id).catch(() => null)); setVendor(await parties.get(s.team.id, p.partyId).catch(() => null));
    })();
  }, [s.team.id, id]);
  useEffect(() => { if (po && new URLSearchParams(window.location.search).get("auto") === "1") { const t = setTimeout(() => window.print(), 400); return () => clearTimeout(t); } }, [po]);
  if (!po) return <SkelBlock />;
  return (
    <div className="print-root">
      <p className="no-print"><Btn onClick={() => window.print()} icon="print">Print / save as PDF</Btn></p>
      <div className="print-page"><PoPaper po={po} co={co} vendor={vendor} /></div>
    </div>
  );
}
