"use client";

/** Last-resort screen when even the page frame fails. It has to bring its own html and body. */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", margin: 0 }}>
        <main style={{ maxWidth: 480, margin: "15vh auto", padding: 24, textAlign: "center" }}>
          <h1 style={{ fontSize: 22, margin: "0 0 8px" }}>Something went wrong</h1>
          <p style={{ color: "#555", margin: "0 0 20px" }}>Please reload the page. If it keeps happening, tell us what you were doing{error.digest ? ` and quote code ${error.digest}` : ""}.</p>
          <button type="button" onClick={reset} style={{ padding: "12px 20px", fontSize: 16, borderRadius: 10, border: 0, background: "#1B5E3F", color: "#fff", cursor: "pointer" }}>Reload</button>
        </main>
      </body>
    </html>
  );
}
