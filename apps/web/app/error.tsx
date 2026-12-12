"use client";
import { useEffect } from "react";

/** Shown when a page breaks while it runs, instead of the framework's blank screen. */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error("page error", error.digest ?? "", error.message); }, [error]);
  return (
    <main style={{ maxWidth: 480, margin: "15vh auto", padding: 24, textAlign: "center", fontFamily: "system-ui, sans-serif" }}>
      <h1 style={{ fontSize: 22, margin: "0 0 8px" }}>Something went wrong</h1>
      <p style={{ color: "#555", margin: "0 0 20px" }}>Nothing you entered was lost on the server. Please try again. If it keeps happening, tell us what you were doing{error.digest ? ` and quote code ${error.digest}` : ""}.</p>
      <button type="button" onClick={reset} style={{ padding: "12px 20px", fontSize: 16, borderRadius: 10, border: 0, background: "#1B5E3F", color: "#fff", cursor: "pointer" }}>Try again</button>
    </main>
  );
}
