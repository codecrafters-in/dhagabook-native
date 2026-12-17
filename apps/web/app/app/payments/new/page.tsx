"use client";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { PaymentsView } from "../payments-view";
function Inner() { const q = useSearchParams(); return <PaymentsView openNew={q.get("kind") === "payment" ? "payment" : "receipt"} presetParty={q.get("partyId") ?? undefined} />; }
export default function Page() { return <Suspense><Inner /></Suspense>; }
