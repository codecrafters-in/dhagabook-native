// Extracted from the design canvas (M_Home: Inter, green brand). Light theme only; the design has no dark mode.
// Web and mobile both read this file. Do not hard-code colours in apps.
export const color = {
  bg: "#F4F8F5", // app background
  surface: "#FFFFFF", // cards, nav
  text: "#16302A",
  textMuted: "#52695F",
  border: "#DCE8E1",
  primary: "#0B6B52", // buttons, links, active
  primaryHover: "#084F3D",
  primaryOnColor: "#FFFFFF",
  primaryTint: "#E6F2EC", // icon tiles, active nav pill
  chartBar: "#CFE8DC",
  // money in / money out cards
  receive: { bg: "#DDF0E6", text: "#0B5A44" },
  pay: { bg: "#FCE8DB", text: "#8A4B2A" },
  alert: "#C9566B", // notification dot
} as const;

export const font = {
  family: "Inter, system-ui, sans-serif",
  weight: { regular: 400, medium: 500, semibold: 600, bold: 700 },
  size: { nav: 11, caption: 12, small: 13, body: 14, base: 15, title: 16, heading: 22, display: 26 },
} as const;

export const space = [0, 4, 6, 8, 10, 12, 14, 16, 22, 24, 32, 48] as const;

export const radius = { sm: 6, md: 10, lg: 12, xl: 16, tile: 18, pill: 999 } as const;

export const size = {
  touch: 44, // minimum tap target
  iconTile: 56,
  icon: 20,
  mobile: { width: 390, height: 844 },
  desktop: { width: 1440 },
} as const;

export const tokens = { color, font, space, radius, size } as const;
export type Tokens = typeof tokens;
