"use client";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { PaymentsView } from "../payments-view";
function Inner() { return <PaymentsView openNew={useSearchParams().get("kind") === "payment" ? "payment" : "receipt"} />; }
export default function Page() { return <Suspense><Inner /></Suspense>; }
