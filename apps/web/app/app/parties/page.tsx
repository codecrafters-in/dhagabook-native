"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

export default function Parties() { const r = useRouter(); useEffect(() => { r.replace("/app/customers"); }, [r]); return null; }
