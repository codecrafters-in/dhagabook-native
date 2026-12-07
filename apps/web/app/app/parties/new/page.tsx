"use client";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import type { PartyKind } from "@dhagabook/shared";
import { PartyForm } from "../_c/party-form";

function Inner() { const k = useSearchParams().get("kind") as PartyKind | null; return <PartyForm firstKind={k ?? undefined} />; }
export default function NewParty() { return <Suspense><Inner /></Suspense>; }
