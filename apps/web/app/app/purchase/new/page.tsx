"use client";
import Link from "next/link";
import { SalesForm } from "../../../components/sales-form";

export default function NewBill() {
  return (
    <>
      <div className="page-h"><div><p className="muted" style={{ margin: 0 }}><Link href="/app/purchase">Purchase</Link></p><h1>New purchase bill</h1></div></div>
      <SalesForm kind="bill" />
    </>
  );
}
