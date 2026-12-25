import { ImageResponse } from "next/og";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

/** The icon used when the app is added to an iPhone home screen. */
export default function AppleIcon() {
  return new ImageResponse(<div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#16302A", color: "#F4EBD6", fontSize: 128, fontWeight: 700 }}>d</div>, size);
}
