import { ImageResponse } from "next/og";

export const size = { width: 64, height: 64 };
export const contentType = "image/png";

/** The browser-tab icon: a dark green tile with a light "d". */
export default function Icon() {
  return new ImageResponse(<div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#16302A", color: "#F4EBD6", fontSize: 44, fontWeight: 700, borderRadius: 14 }}>d</div>, size);
}
