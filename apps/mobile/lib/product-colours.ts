/** Best-guess swatch for a colour name, so typing "Silver" shows silver without picking it by hand. Returns null when nothing matches. */
const BASE: Record<string, string> = {
  black: "#1C1C1C", white: "#FFFFFF", offwhite: "#F5F1E6", cream: "#F3E9CF", ivory: "#F7F2DC", beige: "#D9C7A3", silver: "#C0C0C0", grey: "#8E8E8E", gray: "#8E8E8E", charcoal: "#36454F",
  gold: "#D4AF37", golden: "#D4AF37", yellow: "#F2D024", mustard: "#D9A521", lemon: "#F5E050", orange: "#F08A24", peach: "#F7B58B", coral: "#F47C6B", rust: "#B7410E", saffron: "#F4A300",
  red: "#D32F2F", maroon: "#7B1E2B", wine: "#6D1A36", burgundy: "#6D1A36", pink: "#EC7FA9", rose: "#E8708F", magenta: "#C2185B", fuchsia: "#C2185B", rani: "#D81B73", onion: "#C98BA3", lavender: "#B9A3D9", lilac: "#C8A2C8",
  purple: "#7E3FA3", violet: "#7E3FA3", mauve: "#B784A7", plum: "#6F2A5B", blue: "#2F6FDB", navy: "#1B2A5C", royal: "#2447B8", sky: "#7EC8F2", skyblue: "#7EC8F2", teal: "#1F8A8A", turquoise: "#2DC4C0", aqua: "#47D1D1", indigo: "#3F51B5", denim: "#4F6F9E",
  green: "#2E8B4B", olive: "#7A8B2E", mint: "#8FD9B0", lime: "#A8D82E", bottle: "#0F5B3C", parrot: "#6CC24A", emerald: "#1E8F63", peacock: "#0F7F86", brown: "#7B4B2A", tan: "#C9A27A", coffee: "#5C3B24", chocolate: "#4A2C1A", khaki: "#BDB07A", mehendi: "#7A8B3A", multi: "#C9B8A3",
};
export function colourHex(name: string | null | undefined): string | null {
  const n = (name ?? "").toLowerCase().replace(/[^a-z ]/g, " ").trim();
  if (!n) return null;
  const joined = n.replace(/ /g, "");
  if (BASE[joined]) return BASE[joined]!;
  const words = n.split(/\s+/);
  // the last word is usually the colour ("Peacock green"), but a known shade word ("peacock") is more specific
  for (const w of words) if (BASE[w] && w !== words[words.length - 1]) return BASE[w]!;
  return BASE[words[words.length - 1]!] ?? words.map((w) => BASE[w]).find(Boolean) ?? null;
}
