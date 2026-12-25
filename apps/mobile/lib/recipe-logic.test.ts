import { describe, expect, it } from "vitest";
import { blankLine, blankStep, dropStep, goodError, linesOf, recipeBody, recipeError, scale, stepTime } from "./recipe-logic";

const line = (component: string, step = "", qty = "2") => ({ ...blankLine(), component, qty, step });
const step = (name: string) => ({ ...blankStep(), name });
describe("production recipe", () => {
  it("keeps each material on its own step when an empty step before it is left out", () => {
    const b = recipeBody([line("Cloth", "1"), line("Thread", "3"), line("")], [step("Cutting"), step(" "), step("Stitching")]);
    expect(b.operations.map((o) => o.name)).toEqual(["Cutting", "Stitching"]);
    expect(b.lines.map((l) => l.step)).toEqual([1, 2]);
  });
  it("moves materials when a step is removed", () => expect(dropStep([line("a", "1"), line("b", "2"), line("c", "3")], 1).map((l) => l.step)).toEqual(["1", "", "2"]));
  it("scales one batch to the order, and again when the number changes", () => { expect(linesOf([{ component: "Cloth", qty: 2.5, unit: "m", rate: 0 }], 4)[0]!.qty).toBe("10"); expect(scale("10", 4, 6)).toBe("15"); expect(scale("", 4, 6)).toBe(""); });
  it("says which material has no quantity", () => { expect(recipeError([line("Cloth", "", "")])).toContain("Cloth"); expect(recipeError([line("Cloth")])).toBe(""); });
  it("adds the running time to the time already worked", () => expect(stepTime({ status: "in_progress", runningSince: "2026-12-25T10:00:00Z", workedSec: 600, minutes: 60 }, Date.parse("2026-12-25T10:20:00Z"))).toBe("30 min of 1 h"));
  it("asks for the good pieces, and takes 0", () => { expect(goodError("", 5, "pcs")).not.toBe(""); expect(goodError("0", 5, "pcs")).toBe(""); expect(goodError("6", 5, "pcs")).not.toBe(""); });
});
