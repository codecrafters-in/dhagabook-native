import { ImageResponse } from "next/og";

/** Home-screen icons named in the web manifest: /icons/192 and /icons/512. */
export async function GET(_req: Request, { params }: { params: Promise<{ size: string }> }) {
  const n = (await params).size === "512" ? 512 : 192;
  return new ImageResponse(<div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#16302A", color: "#F4EBD6", fontSize: Math.round(n * 0.7), fontWeight: 700 }}>d</div>, { width: n, height: n });
}
