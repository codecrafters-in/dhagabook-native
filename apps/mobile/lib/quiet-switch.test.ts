import { describe, expect, it } from "vitest";
import { MENU } from "./nav-menu";
import { codeProblem } from "./quiet-switch-logic";

const base = { hasCode: true, change: false, code: "1234", again: "", next: "" };
describe("the owner's code", () => {
  it("is made with at least 4 characters, typed twice", () => {
    expect(codeProblem({ ...base, hasCode: false, code: "123" })).toMatch(/4 characters/);
    expect(codeProblem({ ...base, hasCode: false, again: "1235" })).toMatch(/do not match/);
    expect(codeProblem({ ...base, hasCode: false, again: "1234" })).toBe("");
  });
  it("is asked every time, and a new one is checked too", () => {
    expect(codeProblem({ ...base, code: "" })).toMatch(/Enter/);
    expect(codeProblem({ ...base, change: true, next: "12" })).toMatch(/4 characters/);
    expect(codeProblem(base)).toBe("");
  });
});
it("the phone menu has no point of sale", () => { expect(JSON.stringify(MENU)).not.toMatch(/point of sale/i); });
