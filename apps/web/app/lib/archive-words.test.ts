import { describe, expect, it } from "vitest";
import { archivePath, paperKinds } from "./archive-words";

describe("the Archived filter", () => {
  it("knows saved papers, which can only be archived, from things that can be deleted", () => {
    expect(paperKinds("invoice,sales_draft")).toBe(true); expect(paperKinds("receipt")).toBe(true);
    expect(paperKinds("product")).toBe(false); expect(paperKinds("party:vendor")).toBe(false); expect(paperKinds("")).toBe(false);
  });
  it("opens what still has a page", () => {
    expect(archivePath("payout", "x")).toBe("/app/payments/x"); expect(archivePath("sales_draft", "x")).toBeNull(); expect(archivePath("toString", "x")).toBeNull();
  });
});
