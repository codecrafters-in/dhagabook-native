"use client";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import type { PurchaseOrder } from "@dhagabook/shared";
import { PageHead, SkelBlock } from "../../../components/ds";
import { purchaseOrders } from "../../../lib/api-purchase";
import { useSession } from "../../session";
import { PoForm } from "../po-form";

function Inner() {
  const s = useSession();
  const from = useSearchParams().get("copy");
  const [src, setSrc] = useState<PurchaseOrder | null>(null), [failed, setFailed] = useState(false);
  useEffect(() => { if (from) void purchaseOrders.get(s.team.id, from).then(setSrc, () => setFailed(true)); }, [from, s.team.id]);
  return (
    <>
      <PageHead title="New purchase order" sub={from ? "A copy of an earlier order: check the rates and dates" : "Place an order with a vendor"} crumbs={[{ href: "/app/purchase-orders", label: "Purchase orders" }, { label: "New order" }]} />
      {from && !src && !failed ? <SkelBlock /> : <PoForm copy={src ?? undefined} />}
    </>
  );
}
export default function NewPurchaseOrder() { return <Suspense><Inner /></Suspense>; }
