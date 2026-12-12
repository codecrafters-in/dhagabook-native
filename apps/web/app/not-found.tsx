import Link from "next/link";

export default function NotFound() {
  return (
    <main style={{ maxWidth: 480, margin: "15vh auto", padding: 24, textAlign: "center", fontFamily: "system-ui, sans-serif" }}>
      <h1 style={{ fontSize: 22, margin: "0 0 8px" }}>We could not find that page</h1>
      <p style={{ color: "#555", margin: "0 0 20px" }}>The link may be old, or the document may have been removed.</p>
      <Link href="/app" style={{ display: "inline-block", padding: "12px 20px", fontSize: 16, borderRadius: 10, background: "#1B5E3F", color: "#fff", textDecoration: "none" }}>Go to Home</Link>
    </main>
  );
}
