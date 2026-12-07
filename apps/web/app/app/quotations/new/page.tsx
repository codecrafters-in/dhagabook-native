"use client";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { SalesForm } from "../../../components/sales-form";

function Inner() {
  const q = useSearchParams();
  return <SalesForm kind="quotation" draftId={q.get("draft")} fromId={q.get("from")} editId={q.get("edit")} />;
}
export default function Page() { return <Suspense><Inner /></Suspense>; }
