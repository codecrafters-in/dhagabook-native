"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { SalesForm, type FormKind } from "../../../components/sales-form";

const TITLE = { invoice: "New invoice", quotation: "New quotation", order: "New order" } as const;

function Inner() {
  const k = useSearchParams().get("kind");
  const kind: FormKind = k === "quotation" || k === "order" ? k : "invoice";
  return (
    <>
      <div className="page-h"><div><p className="muted" style={{ margin: 0 }}><Link href="/app/sales">Sales</Link></p><h1>{TITLE[kind]}</h1></div></div>
      <SalesForm kind={kind} />
    </>
  );
}
export default function NewSale() { return <Suspense><Inner /></Suspense>; }
