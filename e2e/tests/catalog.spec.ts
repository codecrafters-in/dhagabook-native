import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// Catalogue screens (products, product detail, categories, labels, import). API mocked; the real rules are proven by the API integration tests.
const tokenPair = { accessToken: "a", refreshToken: "r", expiresIn: 900 };
const px = "data:image/webp;base64,UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==";
const item = (i: number, o: Record<string, unknown> = {}) => ({ id: `p${i}`, designNo: `CP-${i}`, name: `Cotton ${i}`, categoryId: "c1", categoryName: "Cotton", mrp: 165, priceWholesale: 148, unitName: "Meter", unitCode: "MTR", stock: 1240, colourCount: 8, widthCount: 2, lowColour: null, lowCount: 0, archived: false, variantCount: 16, imageId: null, imageUrl: null, thumbUrl: null, lqip: px, ...o });
const named = (names: string[], extra: Record<string, unknown> = {}) => names.map((n, i) => ({ id: `${n}-id`, name: n, sort: i, archived: false, ...extra }));
const v = (id: string, colour: string, size: string, stock: number) => ({ id, sku: `CP1042-${size}-${colour}`.toUpperCase().replace(/ /g, ""), ean13: "2000000000015", sizeId: `${size}-id`, size, colourId: `${colour}-id`, colour, colourHex: "#3F51B5", mrp: null, stock, archived: false });
const detail = {
  id: "p1", designNo: "CP-1042", name: "Cotton Poplin Dobby", description: "", categoryId: "c1", taxRateId: "t5", unitId: "Meter-id", hsn: "5208", mrp: 165, cost: 118, archived: false,
  categoryName: "Cotton", unitName: "Meter", unitCode: "MTR", taxRate: 5, biggerUnitName: "thaan", biggerUnitQty: 90, vendorId: "v1", vendorName: "Navkar Mills",
  priceWholesale: 148, priceLowest: 130, alertBelow: 45, reorderTo: 300, extra: [{ name: "Composition", value: "100% cotton" }, { name: "Weave", value: "Dobby" }],
  stock: 204, godowns: ["Surat godown"], images: [],
  variants: [v("v1", "Indigo", "44 inch", 120), v("v2", "Indigo", "58 inch", 42), v("v3", "Sky blue", "44 inch", 80), v("v4", "Sky blue", "58 inch", 110)],
};

async function boot(page: Page, role = "owner") {
  await page.addInitScript((t) => localStorage.setItem("dhagabook.tokens", JSON.stringify(t)), tokenPair);
  await page.route("**/auth/me", (r) => r.fulfill({ json: { userId: "u", email: "asha@example.com", emailVerified: true, teamId: "t1" } }));
  await page.route("**/teams", (r) => r.fulfill({ json: [{ id: "t1", name: "Asha Textiles", role, ch: false, chManager: false }] }));
  await page.route("**/teams/t1/masters/*", (r) => {
    const k = r.request().url().split("/").pop()!.split("?")[0]!;
    r.fulfill({ json: k === "sizes" ? named(["44 inch", "58 inch"]) : k === "colours" ? named(["Indigo", "Sky blue"], { hex: "#3F51B5" }) : k === "units" ? named(["Meter"], { code: "MTR" }) : k === "taxes" ? named(["GST 5%"], { rate: 5 }) : named(["Surat godown"]) });
  });
  await page.route("**/teams/t1/categories", (r) => r.fulfill({ json: [{ id: "c1", name: "Cotton", parentId: null, defaultTaxRateId: null, defaultHsn: "5208", showOnline: true, products: 74, archived: false }, { id: "c2", name: "Poplin", parentId: "c1", defaultTaxRateId: null, defaultHsn: "", showOnline: true, products: 22, archived: false }] }));
  await page.route("**/teams/t1/option-groups", (r) => r.fulfill({ json: [{ id: "g1", name: "Weave", hint: "Optional extra detail", values: [{ id: "o1", name: "Dobby" }, { id: "o2", name: "Twill" }] }] }));
  await page.route("**/teams/t1/parties?*", (r) => r.fulfill({ json: { items: [{ id: "v1", name: "Navkar Mills" }], nextCursor: null } }));
  await page.route("**/teams/t1/company", (r) => r.fulfill({ json: { legalName: "Shree Ganesh Textiles" } }));
  await page.route("**/teams/t1/products/p1/pricelists", (r) => r.fulfill({ json: [{ id: "pl1", name: "Dealer", priceCode: "DL", price: 140 }] }));
  await page.route("**/teams/t1/products/p1", (r) => r.fulfill({ json: detail }));
}

/** Dropdowns are a button that opens a list of options. Its name is the field, with or without the value chosen now ("Inside: Cotton"). */
const choose = async (page: Page, label: string, option: string) => {
  await page.getByRole("button", { name: new RegExp(`^${label}(: |$)`) }).click();
  await page.getByRole("listbox", { name: label, exact: true }).getByRole("option", { name: option, exact: true }).click();
};

test("products: photo grid shows price, stock, Low badge and options; skeleton while loading", async ({ page }) => {
  await boot(page);
  let release!: () => void; const gate = new Promise<void>((r) => (release = r));
  await page.route("**/teams/t1/products?*", async (r) => { await gate; await r.fulfill({ json: { items: [item(1, { lowCount: 1, lowColour: "Indigo" }), item(2)], nextCursor: null, total: 248 } }); });
  await page.goto("/app/products");
  await expect(page.locator("[aria-busy=true]")).toBeVisible();
  release();
  await expect(page.getByRole("heading", { name: "Products" })).toBeVisible();
  await expect(page.getByText("248 designs, each with its own colors, sizes and photos")).toBeVisible();
  await expect(page.getByText("Low: Indigo")).toBeVisible();
  await expect(page.getByText("8 colors · 2 widths").first()).toBeVisible();
  await expect(page.getByText("1,240 m").first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
});

test("typing a search sends one request after the pause", async ({ page }) => {
  await boot(page);
  const seen: string[] = [];
  await page.route("**/teams/t1/products?*", (r) => { seen.push(new URL(r.request().url()).searchParams.get("q") ?? ""); return r.fulfill({ json: { items: [item(1)], nextCursor: null, total: 1 } }); });
  await page.goto("/app/products");
  await expect(page.getByText("Cotton 1")).toBeVisible();
  seen.length = 0;
  await page.getByLabel("Search name, code or barcode").pressSequentially("cot", { delay: 40 });
  await expect.poll(() => seen.length).toBeGreaterThan(0);
  await page.waitForTimeout(600);
  expect(seen).toEqual(["cot"]);
});

test("filters suit products: category, stock and price (no colour, width, vendor or GST); list view shows the table; load more uses the cursor", async ({ page }) => {
  await boot(page);
  const urls: URL[] = [];
  await page.route("**/teams/t1/products?*", (r) => { const u = new URL(r.request().url()); urls.push(u); return r.fulfill({ json: u.searchParams.get("cursor") ? { items: [item(51)], nextCursor: null, total: 0 } : { items: [item(1)], nextCursor: "abc", total: 60 } }); });
  await page.goto("/app/products");
  await expect(page.getByText("Cotton 1", { exact: true })).toBeVisible();
  const filters = page.getByRole("button", { name: /^Filters/ });
  if (await filters.isVisible()) await filters.click(); // phones keep the filters behind one Filters button
  for (const gone of ["Color", "Width", "Vendor"]) await expect(page.getByRole("button", { name: gone, exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Price", exact: true }).click();
  await page.getByRole("button", { name: "₹500 to ₹1,000" }).click();
  await expect.poll(() => urls.some((u) => u.searchParams.get("minPrice") === "500" && u.searchParams.get("maxPrice") === "1000")).toBe(true);
  await expect(page.getByRole("button", { name: "GST rate", exact: true })).toHaveCount(0);
  await expect(page.getByRole("group", { name: "Category" })).toHaveCount(0); // no second row of category pills above the filters
  await page.getByRole("button", { name: "All categories" }).click();
  await page.getByRole("button", { name: "Cotton", exact: true }).click();
  await expect.poll(() => urls.some((u) => u.searchParams.get("categoryId") === "c1")).toBe(true);
  await page.getByRole("button", { name: "List", exact: true }).click();
  await expect(page.getByRole("columnheader", { name: "Sale price" })).toBeVisible();
  // One more row than the page is fetched ahead (with the cursor), so Next is right without a wait.
  await expect(page.getByText("Cotton 51")).toBeVisible();
  await expect(page.getByText("Showing 1 to 2")).toBeVisible();
  await expect(page.getByRole("button", { name: "Previous page" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Next page" })).toBeDisabled();
  await page.getByRole("combobox", { name: "Rows per page" }).selectOption("10");
  await expect(page.getByText("Cotton 51")).toBeVisible();
});

test("product detail shows every field, the stock grid with Low badge, and saves the edited prices", async ({ page }) => {
  await boot(page);
  let patch: Record<string, unknown> = {};
  await page.route("**/teams/t1/products/p1", (r) => { if (r.request().method() === "PATCH") { patch = r.request().postDataJSON(); return r.fulfill({ json: detail }); } return r.fulfill({ json: detail }); });
  await page.goto("/app/products/p1");
  await expect(page.getByRole("heading", { name: "Cotton Poplin Dobby" })).toBeVisible();
  await expect(page.getByText("CP-1042 · Cotton · 204 m in stock")).toBeVisible();
  for (const [l, val] of [["Name", "Cotton Poplin Dobby"], ["Product code", "CP-1042"], ["Bigger unit", "1 thaan = 90 m"], ["HSN code", "5208"], ["Sale price", "₹148"], ["Retail (MRP)", "₹165"], ["Purchase cost", "₹118"], ["Lowest allowed", "₹130"], ["Alert below", "45 m"], ["Reorder to", "300 m"], ["Composition", "100% cotton"]] as const) {
    await expect(page.getByLabel(l, { exact: true }), l).toHaveValue(val);
  }
  await expect(page.getByLabel("Usual vendor")).toHaveValue("Navkar Mills");
  await expect(page.getByText("Low 42")).toBeVisible();
  await expect(page.getByText("Rows marked Low are under 45 m, the alert level for this product.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Add colors and widths" })).toBeVisible();
  await page.getByLabel("Sale price", { exact: true }).fill("₹150");
  await page.getByRole("button", { name: "Save" }).click();
  await expect.poll(() => patch.priceWholesale).toBe(150);
  expect(patch).toMatchObject({ vendorId: "v1", biggerUnitName: "thaan", biggerUnitQty: 90, alertBelow: 45, reorderTo: 300, mrp: 165, cost: 118, priceLowest: 130 });
});

test("add color creates the colour, adds it to every width and posts opening stock", async ({ page }) => {
  await boot(page);
  let colour: Record<string, unknown> = {}, matrix: Record<string, unknown> = {}, adjust: { lines: { variantId: string; qty: number }[] } = { lines: [] };
  await page.route("**/teams/t1/masters/colours", (r) => { if (r.request().method() === "POST") { colour = r.request().postDataJSON(); return r.fulfill({ status: 201, json: { id: "teal-id", name: "Teal" } }); } return r.fulfill({ json: named(["Indigo"], { hex: "#3F51B5" }) }); });
  await page.route("**/teams/t1/products/p1/matrix", (r) => { matrix = r.request().postDataJSON(); return r.fulfill({ status: 201, json: { ...detail, variants: [...detail.variants, { ...v("v5", "Teal", "44 inch", 0), colourId: "teal-id" }, { ...v("v6", "Teal", "58 inch", 0), colourId: "teal-id" }] } }); });
  await page.route("**/teams/t1/stock/adjust", (r) => { adjust = r.request().postDataJSON(); return r.fulfill({ status: 201, json: {} }); });
  await page.goto("/app/products/p1");
  await page.getByRole("button", { name: "Add colors and widths" }).click();
  const dlg = page.getByRole("dialog", { name: "Add colors and widths" }), colors = dlg.getByRole("group", { name: "New colors" });
  await colors.getByRole("button", { name: "+ Add your own" }).click();
  await colors.getByLabel("New colour name").fill("Teal");
  await colors.getByRole("button", { name: "Add", exact: true }).click();
  await expect(colors.getByRole("button", { name: "Teal" })).toHaveAttribute("aria-pressed", "true");
  expect(colour).toMatchObject({ name: "Teal" });
  await expect(dlg.getByLabel("Teal 58 inch stock")).toBeVisible(); // the new colour gets a box for every width the product has
  await dlg.getByLabel("Teal 44 inch stock").fill("30");
  await dlg.getByRole("button", { name: "Add", exact: true }).click();
  await expect.poll(() => matrix).toEqual({ colourIds: ["teal-id"], sizeIds: [] });
  await expect.poll(() => adjust.lines).toEqual([{ variantId: "v5", qty: 30 }]);
});

test("extra details: add a field from the options and photos upload to the named slot", async ({ page }) => {
  await boot(page);
  let slot = "";
  await page.route("**/teams/t1/products/p1/images?*", (r) => { slot = new URL(r.request().url()).searchParams.get("slot") ?? ""; return r.fulfill({ status: 201, json: { id: "i1", slot, url: "/x", thumbUrl: "/x", lqip: px, width: 1, height: 1 } }); });
  await page.goto("/app/products/p1");
  await page.getByRole("button", { name: "Add a field" }).click();
  await choose(page, "Field", "Another field…");
  await page.getByLabel("Field name").fill("Wash care");
  await page.getByRole("button", { name: "Add field" }).click();
  await expect(page.getByLabel("Wash care", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Photos" }).click();
  await page.getByLabel("Upload Front photo").setInputFiles({ name: "a.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64") });
  await expect.poll(() => slot).toBe("front");
});

test("new product needs a width; picking widths x colours says how many variants and sends the matrix", async ({ page }) => {
  await boot(page);
  let body: Record<string, unknown> = {};
  await page.route("**/teams/t1/products", (r) => { body = r.request().postDataJSON(); return r.fulfill({ status: 201, json: detail }); });
  await page.goto("/app/products/new");
  await page.getByLabel("Name", { exact: true }).fill("Test cloth");
  await page.getByLabel("Product code").fill("T-1");
  await page.getByRole("button", { name: "Add colors and widths" }).click();
  const dlg = page.getByRole("dialog", { name: "Add colors and widths" });
  await dlg.getByRole("button", { name: "44 inch" }).click();
  await dlg.getByRole("button", { name: "58 inch" }).click();
  await dlg.getByRole("button", { name: "Indigo" }).click();
  // Typing stays in the box, Tab and Enter go to the next one, and Tab never leaves the dialog.
  const a = dlg.getByLabel("Indigo 44 inch stock"), b = dlg.getByLabel("Indigo 58 inch stock");
  await a.click(); await page.keyboard.type("125"); await expect(a).toHaveValue("125"); await expect(a).toBeFocused();
  await page.keyboard.press("Tab"); await expect(b).toBeFocused(); await page.keyboard.type("30"); await expect(b).toHaveValue("30");
  await a.focus(); await page.keyboard.press("Enter"); await expect(b).toBeFocused();
  await dlg.getByRole("button", { name: /^Fill the Indigo row with 125/ }).click(); await expect(b).toHaveValue("125");
  await dlg.getByRole("button", { name: "Done" }).focus(); await page.keyboard.press("Tab"); await expect(dlg.getByRole("button", { name: "Close" })).toBeFocused();
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/stock-${test.info().project.name}.png` });
  await dlg.getByRole("button", { name: "Clear" }).click();
  await dlg.getByRole("button", { name: "Done" }).click();
  await expect(page.getByText(/creates 2 variants/)).toBeVisible();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page).toHaveURL(/\/app\/products\/p1$/);
  expect(body).toMatchObject({ designNo: "T-1", sizeIds: ["44 inch-id", "58 inch-id"], colourIds: ["Indigo-id"] });
});

test("new product: add your own width on the spot and it is picked", async ({ page }) => {
  await boot(page);
  let sent: Record<string, unknown> = {};
  await page.route("**/teams/t1/masters/sizes", (r) => { if (r.request().method() === "POST") { sent = r.request().postDataJSON(); return r.fulfill({ status: 201, json: { id: "s52", name: "52 inch" } }); } return r.fallback(); });
  await page.goto("/app/products/new");
  await page.getByRole("button", { name: "Add colors and widths" }).click();
  const widths = page.getByRole("group", { name: "Widths" });
  await widths.getByRole("button", { name: "+ Add your own" }).click();
  await widths.getByLabel("New width name").fill("52 inch");
  await widths.getByRole("button", { name: "Add", exact: true }).click();
  await expect(widths.getByRole("button", { name: "52 inch" })).toHaveAttribute("aria-pressed", "true");
  expect(sent).toMatchObject({ name: "52 inch" });
});

test("categories: tree with counts, option cards, and new category with defaults", async ({ page }) => {
  await boot(page);
  let body: Record<string, unknown> = {};
  await page.route("**/teams/t1/categories", (r) => { if (r.request().method() === "POST") { body = r.request().postDataJSON(); return r.fulfill({ status: 201, json: {} }); } return r.fulfill({ json: [{ id: "c1", name: "Cotton", parentId: null, defaultTaxRateId: null, defaultHsn: "5208", showOnline: true, products: 74, archived: false }, { id: "c2", name: "Poplin", parentId: "c1", defaultTaxRateId: null, defaultHsn: "", showOnline: true, products: 22, archived: false }] }); });
  await page.goto("/app/categories");
  await expect(page.getByRole("heading", { name: "Categories and options" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Poplin\s*22/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Weave" })).toBeVisible();
  await page.getByRole("button", { name: "New category" }).click();
  await page.getByLabel("Category name").fill("Cotton Cambric");
  await choose(page, "Inside", "Cotton");
  await page.getByLabel("Default HSN").fill("5208");
  await page.getByRole("button", { name: "Create category" }).click();
  await expect.poll(() => body.name).toBe("Cotton Cambric");
  expect(body).toMatchObject({ parentId: "c1", defaultHsn: "5208" });
});

test("barcode labels: product from the link fills the table, totals and sheet count follow, QR page loads", async ({ page }) => {
  await boot(page);
  await page.goto("/app/barcode-labels?products=p1");
  await expect(page.getByRole("heading", { name: "Barcode labels" })).toBeVisible();
  await expect(page.getByText("Cotton Poplin Dobby, Indigo").first()).toBeVisible();
  await page.getByLabel("Labels for Cotton Poplin Dobby Indigo 44 inch").fill("30");
  await expect(page.getByText(/33 labels fill 1 sheet/)).toBeVisible();
  await page.getByLabel("Start at label").fill("7");
  await expect(page.getByText(/33 labels fill 2 sheets. Start at label 7 on the first sheet/)).toBeVisible();
  await page.getByRole("button", { name: "Send to printer" }).click();
  const print = page.getByRole("dialog", { name: "Choose printer" });
  for (const b of ["Print labels, 50 x 25 mm", "Print on an A4 sheet", "Save as PDF"]) await expect(print.getByRole("button", { name: b })).toBeVisible();
  await page.goto("/app/qr-labels?products=p1");
  await expect(page.getByRole("heading", { name: "QR labels" })).toBeVisible();
  await expect(page.locator('[aria-label^="QR code"] svg').first()).toBeVisible();
});

test("labels: the product picker is one tidy row per product; Download PDF is a real PDF; print shows only the label pages", async ({ page }) => {
  await boot(page);
  await page.route("**/teams/t1/products?*", (r) => r.fulfill({ json: { items: [item(1), item(2)], nextCursor: null, total: 2 } }));
  await page.goto("/app/barcode-labels?products=p1");
  await page.getByRole("button", { name: "Pick products" }).click();
  const rows = page.locator(".pickrow");
  await expect(rows).toHaveCount(2);
  const [a, b] = await Promise.all([rows.nth(0).boundingBox(), rows.nth(1).boundingBox()]);
  expect(Math.abs(a!.x - b!.x)).toBeLessThan(2); // one column: both rows start at the same left edge
  expect(b!.y).toBeGreaterThan(a!.y + a!.height - 2); // the second row is below the first
  await page.getByRole("button", { name: "Cancel" }).click();
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download PDF" }).click()]);
  expect(dl.suggestedFilename()).toBe("barcode-labels.pdf");
  const bytes = await (await import("node:fs/promises")).readFile((await dl.path())!);
  expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".lbl-page").first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Barcode labels" })).toBeHidden();
  await expect(page.locator(".lbl-page")).toHaveCount(1);
});

test("QR labels and the shop payment QR download a real PDF", async ({ page }) => {
  await boot(page);
  await page.goto("/app/qr-labels?products=p1");
  const [d1] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download PDF" }).click()]);
  expect(d1.suggestedFilename()).toBe("qr-labels.pdf");
  await page.getByRole("tab", { name: "Shop payment QR" }).click();
  await page.getByLabel("UPI ID").fill("shop@bank");
  const [d2] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download PDF" }).click()]);
  expect(d2.suggestedFilename()).toBe("shop-payment-qr.pdf");
});

test("import sends big files in chunks of 500 and lists the rows that failed", async ({ page }) => {
  await boot(page);
  const offsets: string[] = [];
  await page.route("**/teams/t1/products/import*", (r) => {
    const off = new URL(r.request().url()).searchParams.get("offset")!; offsets.push(off);
    return r.fulfill({ json: { created: 500, updated: 0, variants: 3000, errors: off === "500" ? [{ row: 510, message: 'Unknown colour "Purple"' }] : [] } });
  });
  await page.goto("/app/products/import");
  await expect(page.getByText("Drop Excel file here")).toBeVisible();
  const csv = ["designNo,name,sizes", ...Array.from({ length: 1200 }, (_, i) => `D${i},Name ${i},"S,M"`)].join("\n");
  await page.getByLabel("Import file").setInputFiles({ name: "p.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await expect(page.getByText(/1200 product rows found/)).toBeVisible();
  expect(offsets).toEqual([]); // nothing is sent before Import is pressed
  await page.getByRole("button", { name: "Import 1200 rows" }).click();
  await expect(page.getByText(/1500 new, 0 updated/)).toBeVisible();
  expect(offsets).toEqual(["0", "500", "1000"]);
  await expect(page.getByText('Unknown colour "Purple"')).toBeVisible();
});

test("import reads a file saved by Excel: invisible mark first and ; between columns; an .xlsx is told to save as CSV", async ({ page }) => {
  await boot(page);
  let rows: Record<string, string>[] = [];
  await page.route("**/teams/t1/products/import*", (r) => { rows = r.request().postDataJSON().rows; return r.fulfill({ json: { created: 1, updated: 0, variants: 2, errors: [] } }); });
  await page.goto("/app/products/import");
  await page.getByLabel("Import file").setInputFiles({ name: "excel.csv", mimeType: "application/vnd.ms-excel", buffer: Buffer.from("\ufeffdesignNo;name;sizes\nX1;Excel row;\"44 inch,58 inch\"\n") });
  await page.getByRole("button", { name: "Import 1 rows" }).click();
  await expect(page.getByText(/1 new, 0 updated/)).toBeVisible();
  expect(rows).toEqual([{ designNo: "X1", name: "Excel row", sizes: "44 inch,58 inch" }]);
  await page.getByRole("button", { name: "Import another file" }).click();
  await page.getByLabel("Import file").setInputFiles({ name: "real.xlsx", mimeType: "application/octet-stream", buffer: Buffer.from("PK") });
  await expect(page.getByText(/Save As, CSV/)).toBeVisible();
});

test("accessibility and overflow of the catalogue screens", async ({ page }) => {
  test.setTimeout(90_000);
  await boot(page);
  await page.route("**/teams/t1/products?*", (r) => r.fulfill({ json: { items: [item(1), item(2)], nextCursor: null, total: 2 } }));
  // soft: one screen with a problem must not hide the others; the test still fails
  for (const p of ["/app/products", "/app/products/p1", "/app/products/new", "/app/products/import", "/app/categories", "/app/barcode-labels?products=p1", "/app/qr-labels"]) {
    await page.goto(p);
    await page.waitForLoadState("load"); await expect(page.getByRole("heading").first()).toBeVisible();
    const bad = (await new AxeBuilder({ page }).analyze()).violations.filter((x) => x.impact === "serious" || x.impact === "critical");
    expect.soft(bad.map((x) => `${x.id} ${x.nodes.map((n) => n.html.slice(0, 120)).join(" | ")}`), p).toEqual([]);
    expect.soft(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth), p).toBe(false);
  }
});

test("staff can look but has no Add product or Import buttons", async ({ page }) => {
  await boot(page, "staff");
  await page.route("**/teams/t1/products?*", (r) => r.fulfill({ json: { items: [item(1)], nextCursor: null, total: 1 } }));
  await page.goto("/app/products");
  await expect(page.getByText("Cotton 1")).toBeVisible();
  await expect(page.getByRole("link", { name: "Add product" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Import from Excel" })).toHaveCount(0);
});

test("deleting a product moves it to Drafts; Drafts lists it and Restore brings it back", async ({ page }) => {
  await boot(page);
  const patches: Record<string, unknown>[] = [], filters: string[] = [];
  await page.route("**/teams/t1/products?*", (r) => { const a = new URL(r.request().url()).searchParams.get("archived") ?? ""; filters.push(a); return r.fulfill({ json: { items: a === "only" ? [item(7)] : [item(1)], nextCursor: null, total: 1 } }); });
  await page.route("**/teams/t1/products/p1", (r) => { if (r.request().method() === "PATCH") { patches.push(r.request().postDataJSON()); return r.fulfill({ json: detail }); } return r.fulfill({ json: detail }); });
  await page.route("**/teams/t1/products/p7", (r) => { patches.push(r.request().postDataJSON()); return r.fulfill({ json: detail }); });
  await page.goto("/app/products/p1");
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Delete product (move to Drafts)" }).click();
  await expect.poll(() => patches[0]).toMatchObject({ archived: true });
  await expect(page).toHaveURL(/\/app\/products$/);
  await page.getByRole("tab", { name: "Drafts" }).click();
  await expect.poll(() => filters).toContain("only");
  await page.getByRole("button", { name: /^Actions for / }).click();
  await page.getByRole("menuitem", { name: "Restore" }).click();
  await expect.poll(() => patches[1]).toMatchObject({ archived: false });
});

test("products: every card and list row has a menu with Delete that is never cut off; delete moves it to Drafts after a confirm", async ({ page }) => {
  await boot(page);
  const archived: string[] = [];
  await page.route("**/teams/t1/products?*", (r) => r.fulfill({ json: { items: [item(1), item(2)], nextCursor: null, total: 2 } }));
  await page.route("**/teams/t1/products/p2", (r) => { if (r.request().method() === "PATCH") { archived.push(r.request().postData() ?? ""); return r.fulfill({ json: detail }); } return r.fulfill({ json: detail }); });
  await page.goto("/app/products");
  await page.getByRole("button", { name: "Actions for Cotton 2" }).click();
  const menu = page.getByRole("menu");
  for (const t of ["View", "Edit", "Delete"]) await expect(menu.getByText(t, { exact: true })).toBeVisible();
  await menu.getByText("Delete", { exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Delete this product?" })).toBeVisible();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByText("Cotton 2")).toHaveCount(0);
  expect(archived[0]).toContain('"archived":true');
  // list view on a short screen: the last row's menu opens upward, fully on screen
  await page.setViewportSize({ width: 1200, height: 520 });
  await page.getByRole("button", { name: "List", exact: true }).click();
  await page.getByRole("button", { name: "Actions for Cotton 1" }).click();
  const box = await page.getByRole("menu").boundingBox();
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.y + box!.height).toBeLessThanOrEqual(520);
  await expect(page.getByRole("menu").getByText("Delete", { exact: true })).toBeVisible();
});
