import { code128 } from "../lib/code128";

/** A Code 128 barcode with its text underneath. Black on white so any reader can scan it, in dark mode too. */
export function Barcode({ value, height = 56 }: { value: string; height?: number }) {
  const w = code128(value); const total = w.reduce((a, b) => a + b, 0) + 20;
  let x = 10; const bars: { x: number; w: number }[] = [];
  w.forEach((n, i) => { if (i % 2 === 0) bars.push({ x, w: n }); x += n; });
  return (
    <figure className="bc" style={{ margin: 0, display: "inline-flex", flexDirection: "column", alignItems: "center", background: "#fff", color: "#000", padding: "6px 10px", borderRadius: 6 }}>
      <svg role="img" aria-label={`Barcode ${value}`} viewBox={`0 0 ${total} ${height}`} width={Math.min(total * 1.6, 320)} height={height} preserveAspectRatio="none">
        {bars.map((b, i) => <rect key={i} x={b.x} y={0} width={b.w} height={height} fill="#000" />)}
      </svg>
      <figcaption style={{ fontSize: 12, letterSpacing: 1 }}>{value}</figcaption>
    </figure>
  );
}
