import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// S3-AT-04 and the UI side of S3-TC-04/05/06. API mocked; the real rules are proven by the API integration tests.
const tokenPair = { accessToken: "a", refreshToken: "r", expiresIn: 900 };
const px = "data:image/webp;base64,UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==";
const item = (i: number) => ({ id: `p${i}`, designNo: `K-${i}`, name: `Kurta ${i}`, categoryId: null, mrp: 799, archived: false, variantCount: 6, imageId: null, imageUrl: null, thumbUrl: null, lqip: px });

async function boot(page: Page, role = "owner") {
  await page.addInitScript((t) => localStorage.setItem("dhagabook.tokens", JSON.stringify(t)), tokenPair);
  await page.route("**/auth/me", (r) => r.fulfill({ json: { userId: "u", email: "asha@example.com", emailVerified: true, teamId: "t1" } }));
  await page.route("**/teams", (r) => r.fulfill({ json: [{ id: "t1", name: "Asha Textiles", role, ch: false, chManager: false }] }));
  const named = (names: string[]) => names.map((n, i) => ({ id: `${n}-id`, name: n, sort: i, archived: false }));
  await page.route("**/teams/t1/masters/*", (r) => { const k = r.request().url().split("/").pop()!.split("?")[0]; r.fulfill({ json: named(k === "sizes" ? ["S", "M", "L"] : k === "colours" ? ["Red", "Blue"] : ["Male", "Female"]) }); });
  await page.route("**/teams/t1/pricelists", (r) => r.fulfill({ json: [{ id: "pl1", name: "Wholesale", priceCode: "WS", itemCount: 0 }] }));
}

test("catalogue shows skeletons, then a photo grid with lazy images", async ({ page }) => {
  await boot(page);
  let release!: () => void; const gate = new Promise<void>((r) => (release = r));
  await page.route("**/teams/t1/products?*", async (r) => { await gate; await r.fulfill({ json: { items: [item(1), item(2)], nextCursor: null } }); });
  await page.goto("/app/products");
  await expect(page.locator("[aria-busy=true]")).toBeVisible(); // skeleton while loading
  release();
  await expect(page.getByRole("link", { name: /K-1/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
});

test("typing a search sends one request after the pause, not one per key", async ({ page }) => {
  await boot(page);
  const seen: string[] = [];
  await page.route("**/teams/t1/products?*", (r) => { seen.push(new URL(r.request().url()).searchParams.get("q") ?? ""); return r.fulfill({ json: { items: [item(1)], nextCursor: null } }); });
  await page.goto("/app/products");
  await expect(page.getByRole("link", { name: /K-1/ })).toBeVisible();
  seen.length = 0;
  await page.getByLabel("Search products").pressSequentially("kur", { delay: 40 });
  await expect.poll(() => seen.length).toBeGreaterThan(0);
  await page.waitForTimeout(600);
  expect(seen).toEqual(["kur"]);
});

test("load more appends the next page using the cursor", async ({ page }) => {
  await boot(page);
  await page.route("**/teams/t1/products?*", (r) => {
    const cursor = new URL(r.request().url()).searchParams.get("cursor");
    return r.fulfill({ json: cursor ? { items: [item(51)], nextCursor: null } : { items: Array.from({ length: 50 }, (_, i) => item(i)), nextCursor: "abc" } });
  });
  await page.goto("/app/products");
  await page.getByRole("button", { name: "Load more" }).click();
  await expect(page.getByRole("link", { name: /K-51/ })).toBeVisible();
  await expect(page.locator(".pcard")).toHaveCount(51);
});

test("new design: picking 3 sizes x 2 colours says 6 variants and sends the matrix", async ({ page }) => {
  await boot(page);
  let body: Record<string, unknown> = {};
  await page.route("**/teams/t1/products", (r) => { body = r.request().postDataJSON(); return r.fulfill({ status: 201, json: { id: "p9", designNo: "K-9", name: "x", description: "", categoryId: null, taxRateId: null, unitId: null, hsn: "", mrp: 0, cost: 0, archived: false, variants: [], images: [] } }); });
  await page.route("**/teams/t1/products/p9", (r) => r.fulfill({ json: { id: "p9", designNo: "K-9", name: "x", description: "", categoryId: null, taxRateId: null, unitId: null, hsn: "", mrp: 0, cost: 0, archived: false, variants: [], images: [] } }));
  await page.goto("/app/products/new");
  await page.getByLabel("Design number").fill("K-9");
  await page.getByLabel("Name").fill("Test kurta");
  for (const n of ["S", "M", "L"]) await page.getByRole("button", { name: n, exact: true }).click();
  for (const n of ["Red", "Blue"]) await page.getByRole("button", { name: n, exact: true }).click();
  await expect(page.getByText(/creates 6 variants/)).toBeVisible();
  await page.getByRole("button", { name: "Create design" }).click();
  await expect(page).toHaveURL(/\/app\/products\/p9$/);
  expect((body.sizeIds as string[]).length).toBe(3);
  expect((body.colourIds as string[]).length).toBe(2);
});

test("import sends big files in chunks of 500 and lists the rows that failed", async ({ page }) => {
  await boot(page);
  const offsets: string[] = [];
  await page.route("**/teams/t1/products/import*", (r) => {
    const off = new URL(r.request().url()).searchParams.get("offset")!; offsets.push(off);
    return r.fulfill({ json: { created: 500, updated: 0, variants: 3000, errors: off === "500" ? [{ row: 510, message: 'Unknown colour "Purple"' }] : [] } });
  });
  await page.goto("/app/products/import");
  const csv = ["designNo,name,sizes", ...Array.from({ length: 1200 }, (_, i) => `D${i},Name ${i},"S,M"`)].join("\n");
  await page.locator("input[type=file]").setInputFiles({ name: "p.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await expect(page.getByText(/1500 new|new, 0 updated/)).toBeVisible();
  expect(offsets).toEqual(["0", "500", "1000"]);
  await expect(page.getByText('Unknown colour "Purple"')).toBeVisible();
});

test("20 labels print at 38 x 38 mm and every label's text fits", async ({ page }) => {
  await boot(page);
  const rows = Array.from({ length: 20 }, (_, i) => ({ variantId: `v${i}`, sku: `K100-M-RED-${i}`, ean13: "2000000000015".slice(0, 12) + "5", designNo: `K-${100 + i}`, name: "Cotton Kurta With A Rather Long Name", size: "XXL", colour: "Maroon", price: 1299, priceCode: "WS" }));
  await page.route("**/teams/t1/labels*", (r) => r.fulfill({ json: rows }));
  await page.goto("/app/products/labels?ids=" + rows.map((r) => r.variantId).join(","));
  await expect(page.locator(".label")).toHaveCount(20);
  await expect(page.locator(".label svg").first()).toBeVisible();
  const bad = await page.locator(".label").evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1).length);
  expect(bad).toBe(0);
  const box = await page.locator(".label").first().boundingBox();
  expect(Math.round(box!.width / 3.7795)).toBe(38); // 96 dpi: 1 mm = 3.78 px
});

test("labels can switch to QR codes", async ({ page }) => {
  await boot(page);
  await page.route("**/teams/t1/labels*", (r) => r.fulfill({ json: [{ variantId: "v1", sku: "K1", ean13: "2000000000015", designNo: "K-1", name: "Kurta", size: "M", colour: "Red", price: 799, priceCode: "" }] }));
  await page.goto("/app/products/labels?ids=v1");
  await page.locator("select:has(option[value=qr])").selectOption("qr");
  await expect(page.locator('.label [aria-label^="QR code"] svg')).toBeVisible();
});

test("accessibility and overflow of the catalogue screens", async ({ page }) => {
  await boot(page);
  await page.route("**/teams/t1/products?*", (r) => r.fulfill({ json: { items: [item(1), item(2)], nextCursor: null } }));
  await page.route("**/teams/t1/pricelists/pl1/items", (r) => r.fulfill({ json: [] }));
  for (const p of ["/app/products", "/app/products/new", "/app/products/import", "/app/pricelists"]) {
    await page.goto(p);
    await page.waitForLoadState("networkidle");
    expect((await new AxeBuilder({ page }).analyze()).violations, p).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth), p).toBe(false);
  }
});

test("staff can look but has no New design or Import buttons", async ({ page }) => {
  await boot(page, "staff");
  await page.route("**/teams/t1/products?*", (r) => r.fulfill({ json: { items: [item(1)], nextCursor: null } }));
  await page.goto("/app/products");
  await expect(page.getByRole("link", { name: /K-1/ })).toBeVisible();
  await expect(page.getByRole("link", { name: "New design" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Import" })).toHaveCount(0);
});
