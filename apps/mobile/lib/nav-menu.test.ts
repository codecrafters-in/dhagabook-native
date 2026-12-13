import { describe, expect, it } from "vitest";
import { filterMenu, tabFor, MENU, NEW_GROUPS } from "./nav-menu";

describe("filterMenu", () => {
  it("returns everything for an empty search", () => expect(filterMenu("  ")).toEqual(MENU));
  it("matches item names", () => expect(filterMenu("debit").flatMap((g) => g.items.map((i) => i.label))).toEqual(["Debit notes"]));
  it("matches a group name and keeps all its items", () => expect(filterMenu("production")[0]?.items.length).toBe(3));
  it("finds nothing for gibberish", () => expect(filterMenu("zzzz")).toEqual([]));
});
describe("tabFor", () => {
  it("keeps the bar on purchase and production screens under More", () => { expect(tabFor("/purchase/abc")).toBe("more"); expect(tabFor("/production")).toBe("more"); });
  it("maps sell, stock, parties", () => { expect(tabFor("/invoice/1")).toBe("sell"); expect(tabFor("/product/new")).toBe("stock"); expect(tabFor("/party/3")).toBe("parties"); });
  it("has no bar on sign in", () => { expect(tabFor("/login")).toBeNull(); expect(tabFor("/")).toBeNull(); });
});
describe("new menu", () => it("has every route start with a slash", () => expect(NEW_GROUPS.flatMap((g) => g.items).every((i) => i.href.startsWith("/"))).toBe(true)));
