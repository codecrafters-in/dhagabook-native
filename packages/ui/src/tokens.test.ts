import { describe, expect, it } from "vitest";
import { color, contrastRatio, cssVariables, tokens } from "./index";

describe("design tokens", () => {
  it("has a spacing scale starting at 0 and every colour is #RRGGBB", () => {
    expect(tokens.space[0]).toBe(0);
    const flat = [color.bg, color.surface, color.text, color.textMuted, color.border, color.primary, color.primaryHover, color.primaryTint, color.chartBar, color.receive.bg, color.receive.text, color.pay.bg, color.pay.text, color.alert];
    for (const c of flat) expect(c).toMatch(/^#[0-9A-F]{6}$/);
  });
  it("meets WCAG AA (4.5:1) for text pairs used in the design", () => {
    const pairs: [string, string][] = [
      [color.text, color.bg], [color.text, color.surface], [color.textMuted, color.surface], [color.textMuted, color.bg],
      [color.primary, color.surface], [color.primaryOnColor, color.primary], [color.primary, color.primaryTint],
      [color.receive.text, color.receive.bg], [color.pay.text, color.pay.bg],
    ];
    for (const [fg, bg] of pairs) expect(contrastRatio(fg, bg), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
  });
  it("contrast helper is correct for black on white", () => expect(contrastRatio("#000000", "#FFFFFF")).toBeCloseTo(21, 0));
  it("emits css variables", () => expect(cssVariables).toContain("--color-primary:#0B6B52"));
});
