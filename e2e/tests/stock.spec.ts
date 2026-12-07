import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// S5 UI. API mocked; ledger, locking and negative-stock rules are proven by the API integration tests.
const tokenPair = { accessToken: "a", refreshToken: "r", expiresIn: 900 };
const godowns = [{ id: "g1", name: "Main godown", sort: 0, archived: false }, { id: "g2", name: "Shop", sort: 1, archived: false }];
const row = { variantId: "v1", godownId: "g1", qty: 50, sku: "K1-S-RED", designNo: "K-1", name: "Kurta", size: "S", colour: "Red" };

async function boot(page: Page, role = "owner") {
  await page.addInitScript((t) => localStorage.setItem("dhagabook.tokens", JSON.stringify(t)), tokenPair);
  await page.route("**/auth/me", (r) => r.fulfill({ json: { userId: "u", email: "asha@example.com", emailVerified: true, teamId: "t1" } }));
  await page.route("**/teams", (r) => r.fulfill({ json: [{ id: "t1", name: "Asha Textiles", role, ch: false, chManager: false }] }));
  await page.route("**/teams/t1/masters/godowns", (r) => r.fulfill({ json: godowns }));
  await page.route("**/teams/t1/masters/*", (r) => { if (!r.request().url().includes("godowns")) return r.fulfill({ json: [{ id: "s1", name: "S", sort: 0, archived: false }] }); return r.fallback(); });
  await page.route("**/teams/t1/stock/summary", (r) => r.fulfill({ json: [{ godownId: "g1", godown: "Main godown", pieces: 50, variants: 1, bundles: 0 }, { godownId: "g2", godown: "Shop", pieces: 0, variants: 0, bundles: 0 }] }));
}

test("stock shows godown totals, rows, one search request, and passes axe", async ({ page }) => {
  await boot(page);
  const seen: string[] = [];
  await page.route("**/teams/t1/stock/levels*", (r) => { seen.push(new URL(r.request().url()).searchParams.get("q") ?? ""); return r.fulfill({ json: { items: [row], nextCursor: null } }); });
  await page.goto("/app/stock");
  await expect(page.getByRole("cell", { name: "K1-S-RED" })).toBeVisible();
  await expect(page.getByText("50", { exact: true }).first()).toBeVisible();
  seen.length = 0;
  await page.getByLabel("Search stock").fill("k1");
  await page.waitForTimeout(700);
  expect(seen).toEqual(["k1"]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
  const axe = await new AxeBuilder({ page }).analyze();
  expect(axe.violations.filter((v) => v.impact === "critical" || v.impact === "serious")).toEqual([]);
});

test("adjust: find a design, pick a variant, save sends the signed quantity", async ({ page }) => {
  await boot(page);
  let body: Record<string, unknown> = {};
  await page.route("**/teams/t1/products?*", (r) => r.fulfill({ json: { items: [{ id: "p1", designNo: "K-1", name: "Kurta", categoryId: null, mrp: 1, archived: false, variantCount: 1, imageId: null, imageUrl: null, thumbUrl: null, lqip: null }], nextCursor: null } }));
  await page.route("**/teams/t1/products/p1", (r) => r.fulfill({ json: { id: "p1", designNo: "K-1", name: "Kurta", description: "", categoryId: null, taxRateId: null, unitId: null, hsn: "", mrp: 1, cost: 0, archived: false, images: [], variants: [{ id: "v1", sku: "K1-S-RED", ean13: "2000000000008", sizeId: "s1", size: "S", colourId: null, colour: "Red", mrp: null, archived: false }] } }));
  await page.route("**/teams/t1/stock/adjust", (r) => { body = r.request().postDataJSON(); return r.fulfill({ status: 201, json: { id: "d1", kind: "adjust", moves: [] } }); });
  await page.route("**/teams/t1/stock/docs*", (r) => r.fulfill({ json: { items: [], nextCursor: null } }));
  await page.goto("/app/stock/new/adjust");
  await page.getByLabel("Find a design").fill("k-1");
  await page.getByRole("option", { name: /K-1/ }).click();
  await page.getByRole("button", { name: "S Red" }).click();
  await page.getByLabel(/Change .* for K1-S-RED/).fill("-3");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/\/app\/stock\/history$/);
  expect(body).toMatchObject({ godownId: "g1", lines: [{ variantId: "v1", qty: -3 }] });
});

test("the server's 'not enough stock' reason is shown", async ({ page }) => {
  await boot(page);
  await page.route("**/teams/t1/products?*", (r) => r.fulfill({ json: { items: [{ id: "p1", designNo: "K-1", name: "Kurta", categoryId: null, mrp: 1, archived: false, variantCount: 1, imageId: null, imageUrl: null, thumbUrl: null, lqip: null }], nextCursor: null } }));
  await page.route("**/teams/t1/products/p1", (r) => r.fulfill({ json: { id: "p1", designNo: "K-1", name: "Kurta", description: "", categoryId: null, taxRateId: null, unitId: null, hsn: "", mrp: 1, cost: 0, archived: false, images: [], variants: [{ id: "v1", sku: "K1-S-RED", ean13: "2000000000008", sizeId: "s1", size: "S", colourId: null, colour: "Red", mrp: null, archived: false }] } }));
  await page.route("**/teams/t1/stock/transfer", (r) => r.fulfill({ status: 400, json: { statusCode: 400, message: "Not enough stock of K1-S-RED: 5 available, 9 needed" } }));
  await page.goto("/app/stock/new/transfer");
  await page.getByLabel("Find a design").fill("k-1");
  await page.getByRole("option", { name: /K-1/ }).click();
  await page.getByRole("button", { name: "S Red" }).click();
  await page.getByLabel(/Quantity for/).fill("9");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Not enough stock" })).toBeVisible();
});

test("transfer to the same godown cannot be saved", async ({ page }) => {
  await boot(page);
  await page.goto("/app/stock/new/transfer");
  await page.getByLabel("To").selectOption("g1");
  await expect(page.getByRole("button", { name: "Save" })).toBeDisabled();
});

test("bundles: make sends the count and shows the result", async ({ page }) => {
  await boot(page);
  let made: Record<string, unknown> = {};
  const b = { id: "b1", productId: "p1", designNo: "K-1", colourId: null, name: "Red set of 3", archived: false, items: [{ sizeId: "s1", size: "S", qty: 1 }], onHand: [] };
  await page.route("**/teams/t1/bundles", (r) => r.fulfill({ json: [b] }));
  await page.route("**/teams/t1/products?*", (r) => r.fulfill({ json: { items: [], nextCursor: null } }));
  await page.route("**/teams/t1/bundles/b1/make", (r) => { made = r.request().postDataJSON(); return r.fulfill({ status: 201, json: { id: "d", kind: "make", moves: [] } }); });
  await page.goto("/app/bundles");
  await page.getByLabel("Number of bundles").fill("10");
  await page.getByRole("button", { name: "Make", exact: true }).click();
  await expect(page.getByText("Made 10 × Red set of 3.")).toBeVisible();
  expect(made).toEqual({ godownId: "g1", count: 10 });
});
