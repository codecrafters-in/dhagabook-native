import { describe, expect, it } from "vitest";
import { can } from "@dhagabook/shared";
import { existsSync } from "node:fs";
import { menuFor, newFor, tabFor, MENU, NEW_GROUPS } from "./nav-menu";

describe("tabFor", () => {
  it("keeps the bar on purchase and production screens outside the four tabs", () => { expect(tabFor("/purchase/abc")).toBe("more"); expect(tabFor("/production")).toBe("more"); });
  it("maps sell, stock, parties", () => { expect(tabFor("/invoice/1")).toBe("sell"); expect(tabFor("/product/new")).toBe("stock"); expect(tabFor("/party/3")).toBe("parties"); });
  it("has no bar on sign in", () => { expect(tabFor("/signup")).toBeNull(); expect(tabFor("/setup")).toBeNull(); expect(tabFor("/settings")).toBe("more"); expect(tabFor("/login")).toBeNull(); expect(tabFor("/")).toBeNull(); });
});
describe("new menu", () => it("has every route start with a slash", () => expect(NEW_GROUPS.flatMap((g) => g.items).every((i) => i.href.startsWith("/"))).toBe(true)));
describe("what a person sees", () => {
  const off = { production: false, staff: false, eInvoice: false }, on = { production: true, staff: true, eInvoice: true };
  const ids = (role: string, parts = on) => menuFor((m, a) => can(role, m, a), parts).map((g) => g.id);
  it("hides the optional parts that are switched off", () => { expect(ids("owner", off)).not.toContain("production"); expect(ids("owner")).toEqual(MENU.map((g) => g.id).filter((x) => x !== "followups")); /* it is inside Accounts for whoever sees that */ });
  it("hides what a role may not open", () => { expect(ids("staff")).not.toContain("sales"); expect(ids("salesperson")).not.toContain("purchase"); });
  it("fits a role the company made", () => {
    const cashier = { payments: "create", parties: "view", masters: "view" } as const, menu = menuFor((m, a) => can(cashier, m, a), on);
    expect(menu.map((g) => g.id)).toEqual(["parties", "accounts", "wa", "archive", "settings"]);
    expect(menu.find((g) => g.id === "accounts")!.items.map((i) => i.label)).toEqual(["Payments", "Expenses", "Cash and bank"]);
    expect(menuFor((m, a) => can({ crm: "edit" }, m, a), on).map((g) => g.id)).toContain("followups");
  });
  it("offers only what a role may create", () => expect(newFor((m, a) => can("salesperson", m, a), on).flatMap((g) => g.items.map((i) => i.label))).not.toContain("New purchase bill"));
});
it("every link in the menus opens a screen that exists", () => {
  const hrefs = [...MENU.flatMap((g) => g.items), ...NEW_GROUPS.flatMap((g) => g.items)].map((i) => i.href.split("?")[0]!);
  expect(hrefs.filter((h) => !existsSync(`${__dirname}/../app${h}.tsx`) && !existsSync(`${__dirname}/../app${h}/index.tsx`))).toEqual([]);
});
import { settingsFor } from "./settings-nav";
describe("settings", () => {
  it("opens as its own page, with nothing to unfold", () => expect(MENU.find((g) => g.id === "settings")?.href).toBe("/settings"));
  it("shows a role only the pages it may open", () => {
    const ids = (role: string) => settingsFor((m, a) => can(role, m, a)).flatMap((g) => g.items.map((i) => i.id));
    expect(ids("owner")).toHaveLength(14); expect(ids("salesperson")).toEqual(["taxes", "terms", "godowns", "units"]); expect(ids("employee")).toEqual([]);
  });
});
