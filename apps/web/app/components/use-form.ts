"use client";
import { useState } from "react";
import { ApiError } from "../lib/api";

/** Runs an async submit once at a time (no double submits) and turns API errors into a message. */
export function useSubmit(fn: () => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  async function submit(e?: { preventDefault(): void }) {
    e?.preventDefault();
    if (busy) return;
    setBusy(true); setError(undefined);
    try { await fn(); } catch (err) { setError(err instanceof ApiError ? err.message : "Could not reach the server. Check your connection."); }
    finally { setBusy(false); }
  }
  return { busy, error, submit };
}
