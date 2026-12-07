"use client";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import type { PurchaseOrder } from "@dhagabook/shared";
import { ApiError } from "../../../../lib/api";
import { purchaseOrders } from "../../../../lib/api-purchase";
import { Empty, PageHead } from "../../../../components/ds";
import { useSession } from "../../../session";
import { PoForm } from "../../po-form";

export default function EditPurchaseOrder() {
  const { id } = useParams<{ id: string }>();
  const s = useSession();
  const [po, setPo] = useState<PurchaseOrder | null>(null);
  const [error, setError] = useState<string>();
  useEffect(() => { void purchaseOrders.get(s.team.id, id).then(setPo, (e) => setError(e instanceof ApiError ? e.message : "Could not load the order.")); }, [s.team.id, id]);
  return (
    <>
      <PageHead title={po ? `Edit ${po.number}` : "Edit purchase order"} crumbs={[{ href: "/app/purchase-orders", label: "Purchase orders" }, ...(po ? [{ href: `/app/purchase-orders/${po.id}`, label: po.number }] : []), { label: "Edit" }]} />
      {error ? <p className="err" role="alert">{error}</p> : !po ? <Empty>Loading…</Empty> : po.status !== "draft" && po.status !== "sent" ? <p className="err" role="alert">This order can no longer be edited.</p> : <PoForm edit={po} />}
    </>
  );
}
