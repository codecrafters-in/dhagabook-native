import { describe, expect, it } from "vitest";
import { covered, scrollFor } from "./keyboard-logic";

describe("covered", () => {
  it("is nothing without a keyboard, or when the view ends above it", () => {
    expect(covered(800, null, 800)).toBe(0);
    expect(covered(480, { top: 500, height: 300 }, 800)).toBe(0);
  });
  it("is the part under the keyboard", () => expect(covered(776, { top: 500, height: 276 }, 800)).toBe(276));
  it("works from the height when the phone gives no top", () => expect(covered(800, { top: 0, height: 300 }, 800)).toBe(300));
});

describe("scrollFor", () => {
  it("stays when the field and its label show", () => expect(scrollFor({ y: 100, height: 48 }, 0, 400)).toBeNull());
  it("brings up a field that is below the edge", () => expect(scrollFor({ y: 600, height: 48 }, 0, 400)).toBe(264));
  it("brings down a field that is above the edge", () => expect(scrollFor({ y: 100, height: 48 }, 300, 400)).toBe(66));
  it("shows the start of a field taller than the space", () => expect(scrollFor({ y: 600, height: 500 }, 0, 400)).toBe(566));
});
