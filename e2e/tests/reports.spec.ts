import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// S12 UI. API mocked; reconciliation of the figures is proven by apps/api/src/reports.int.test.ts.
const tokenPair = { accessToken: "a", refreshToken: "r", expiresIn: 900 };
const dash = { salesToday: 9030, salesMonth: 9030, receivable: 8030, payable: 700, cashAndBank: 2000, negativeStock: 1, trend: Array.from({ length: 30 }, (_, i) => ({ date: `2026-12-${String((i % 28) + 1).padStart(2, "0")}`, total: i * 10 })), topDesigns: [{ designNo: "K-1", name: "Kurta", qty: 14, amount: 8500 }] };

async function boot(page: Page, ch = false) {
  await page.addInitScript((t) => localStorage.setItem("dhagabook.tokens", JSON.stringify(t)), tokenPair);
  await page.route("**/auth/me", (r) => r.fulfill({ json: { userId: "u", email: "asha@example.com", emailVerified: true, teamId: "t1" } }));
  await page.route("**/teams", (r) => r.fulfill({ json: [{ id: "t1", name: "Asha Textiles", role: "owner", ch, chManager: ch }] }));
}

test("dashboard shows the figures, the best sellers and a negative-stock warning, and switches books", async ({ page }) => {
  await boot(page, true);
  const books: string[] = [];
  await page.route("**/teams/t1/reports/dashboard*", (r) => { books.push(new URL(r.request().url()).searchParams.get("book") ?? ""); return r.fulfill({ json: dash }); });
  await page.goto("/app");
  await expect(page.getByTestId("sales-today")).toHaveText("9,030.00");
  await expect(page.getByTestId("receivable")).toHaveText("8,030.00");
  await expect(page.getByText("1 item(s) have negative stock")).toBeVisible();
  await expect(page.getByText(/K-1 Kurta · 14 pcs/)).toBeVisible();
  await page.getByRole("button", { name: "CH", exact: true }).click();
  await expect.poll(() => books.at(-1)).toBe("ch");
  expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
  const axe = await new AxeBuilder({ page }).analyze();
  expect(axe.violations.filter((v) => v.impact === "critical" || v.impact === "serious")).toEqual([]);
});

test("a team without the CH right sees no Books switch", async ({ page }) => {
  await boot(page, false);
  await page.route("**/teams/t1/reports/dashboard*", (r) => r.fulfill({ json: dash }));
  await page.goto("/app");
  await expect(page.getByTestId("sales-today")).toBeVisible();
  await expect(page.getByRole("group", { name: "Books" })).toHaveCount(0);
});

test("sales report lists rows, totals them, and exports CSV safely", async ({ page }) => {
  await boot(page);
  await page.route("**/teams/t1/reports/sales-by*", (r) => r.fulfill({ json: [{ label: "K-1 · Kurta", qty: 14, amount: 8500 }, { label: "=HYPERLINK(\"x\")", qty: 1, amount: 100 }] }));
  await page.goto("/app/reports");
  await expect(page.getByTestId("report-total")).toHaveText("8,600.00");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export CSV" }).click()]);
  const text = await (await import("node:fs/promises")).readFile((await dl.path())!, "utf8");
  expect(text.split("\n")[0]).toBe("Name,Pieces,Amount");
  expect(text).toContain("'=HYPERLINK");
  const axe = await new AxeBuilder({ page }).analyze();
  expect(axe.violations.filter((v) => v.impact === "critical" || v.impact === "serious")).toEqual([]);
});

test("stock summary shows a column per godown", async ({ page }) => {
  await boot(page);
  await page.route("**/teams/t1/masters/godowns", (r) => r.fulfill({ json: [{ id: "g1", name: "Main godown", sort: 0, archived: false }, { id: "g2", name: "Shop", sort: 1, archived: false }] }));
  await page.route("**/teams/t1/reports/stock", (r) => r.fulfill({ json: [{ productId: "p1", designNo: "K-1", name: "Kurta", total: 150, byGodown: { g1: 100, g2: 50 } }] }));
  await page.goto("/app/reports");
  await page.getByRole("button", { name: "Stock summary" }).click();
  await expect(page.getByRole("columnheader", { name: "Shop" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "150" })).toBeVisible();
});
