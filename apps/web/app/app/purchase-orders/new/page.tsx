"use client";
import { PageHead } from "../../../components/ds";
import { PoForm } from "../po-form";

export default function NewPurchaseOrder() {
  return (
    <>
      <PageHead title="New purchase order" sub="Place an order with a vendor" crumbs={[{ href: "/app/purchase-orders", label: "Purchase orders" }, { label: "New order" }]} />
      <PoForm />
    </>
  );
}
