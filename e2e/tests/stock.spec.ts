import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// Stock screens. API mocked; ledger, locking and negative-stock rules are proven by the API integration tests.
const tokenPair = { accessToken: "a", refreshToken: "r", expiresIn: 900 };
const godowns = [{ id: "g1", name: "Surat godown", sort: 0, archived: false }, { id: "g2", name: "Shop", sort: 1, archived: false }];
const row = (o: object = {}) => ({ variantId: "v1", productId: "p1", designNo: "K-1", name: "Cotton Poplin Dobby", categoryId: null, size: "58 inch", colour: "Indigo", colourHex: "#2B3A8C", onHand: 42, promised: 0, free: 42, alertBelow: 45, low: true, unit: "m", ...o });
const hit = { variantId: "v1", sku: "K1", label: "Cotton Poplin Dobby, Indigo 58 inch", qty: 42, unit: "m" };

async function boot(page: Page) {
  await page.addInitScript((t) => localStorage.setItem("dhagabook.tokens", JSON.stringify(t)), tokenPair);
  await page.route("**/auth/me", (r) => r.fulfill({ json: { userId: "u", email: "asha@example.com", emailVerified: true, teamId: "t1" } }));
  await page.route("**/teams", (r) => r.fulfill({ json: [{ id: "t1", name: "Asha Textiles", role: "owner", ch: false, chManager: false }] }));
  await page.route("**/teams/t1/masters/godowns", (r) => r.fulfill({ json: godowns }));
  await page.route("**/teams/t1/masters/categories", (r) => r.fulfill({ json: [{ id: "c1", name: "Cotton", sort: 0, archived: false }] }));
  await page.route("**/teams/t1/stock/variants*", (r) => r.fulfill({ json: [hit] }));
}
const clean = async (page: Page) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
  const axe = await new AxeBuilder({ page }).analyze();
  expect(axe.violations.filter((v) => v.impact === "critical" || v.impact === "serious")).toEqual([]);
};

test("stock shows KPIs, low badge, one search request, and passes axe", async ({ page }) => {
  await boot(page);
  const seen: string[] = [];
  await page.route("**/teams/t1/stock/overview*", (r) => { seen.push(new URL(r.request().url()).searchParams.get("q") ?? ""); return r.fulfill({ json: { kpis: { stockValue: 4862300, totalOnHand: 14820, designs: 248, belowAlert: 5, slowMoving: 12 }, items: [row()], nextOffset: null } }); });
  await page.goto("/app/stock");
  await expect(page.getByRole("heading", { name: "Stock", exact: true })).toBeVisible();
  await expect(page.getByText("₹48,62,300")).toBeVisible();
  await expect(page.getByRole("cell", { name: /Cotton Poplin Dobby$/ })).toBeVisible();
  await expect(page.getByText("Low", { exact: true })).toBeVisible();
  seen.length = 0;
  await page.getByLabel("Search product or color").fill("indigo");
  await page.waitForTimeout(700);
  expect(seen).toEqual(["indigo"]);
  await clean(page);
});

test("stock uses the product unit, not metres, and totals are per unit", async ({ page }) => {
  await boot(page);
  await page.route("**/teams/t1/stock/overview*", (r) => r.fulfill({ json: { kpis: { stockValue: 1000, totalOnHand: 300, totals: [{ unit: "pcs", qty: 280 }, { unit: "m", qty: 20 }], designs: 2, belowAlert: 0, slowMoving: 0 }, items: [row({ unit: "pcs", onHand: 280, free: 280 })], nextOffset: null } }));
  await page.goto("/app/stock");
  await expect(page.getByText("280 pcs + 20 m")).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "On hand (pcs)" })).toBeVisible();
});

test("adjust stock sends the difference with the reason", async ({ page }) => {
  await boot(page);
  let body: Record<string, unknown> = {};
  await page.route("**/teams/t1/stock/overview*", (r) => r.fulfill({ json: { kpis: { stockValue: 0, totalOnHand: 0, designs: 0, belowAlert: 0, slowMoving: 0 }, items: [], nextOffset: null } }));
  await page.route("**/teams/t1/stock/adjust", (r) => { body = r.request().postDataJSON(); return r.fulfill({ status: 201, json: { id: "d1", kind: "adjust", moves: [] } }); });
  await page.goto("/app/stock/adjust");
  await page.getByRole("combobox", { name: "Product" }).click();
  await page.getByRole("option", { name: /Cotton Poplin/ }).click();
  await page.getByLabel("Counted stock").fill("48");
  await expect(page.getByLabel("Difference")).toHaveValue("+6 m");
  await page.getByRole("button", { name: "Save adjustment" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  expect(body).toMatchObject({ godownId: "g1", reason: "Counting correction", lines: [{ variantId: "v1", qty: 6 }] });
});

test("the server's 'not enough stock' reason is shown", async ({ page }) => {
  await boot(page);
  await page.route("**/teams/t1/stock/overview*", (r) => r.fulfill({ json: { kpis: { stockValue: 0, totalOnHand: 0, designs: 0, belowAlert: 0, slowMoving: 0 }, items: [], nextOffset: null } }));
  await page.route("**/teams/t1/stock/adjust", (r) => r.fulfill({ status: 400, json: { statusCode: 400, message: "Not enough stock of K1: 5 available, 9 needed" } }));
  await page.goto("/app/stock/adjust");
  await page.getByRole("combobox", { name: "Product" }).click();
  await page.getByRole("option", { name: /Cotton Poplin/ }).click();
  await page.getByLabel("Counted stock").fill("0");
  await page.getByRole("button", { name: "Save adjustment" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Not enough stock" })).toBeVisible();
});

test("transfers list, receive an on-the-way transfer, and new transfer to the same godown is refused", async ({ page }) => {
  await boot(page);
  let received = false;
  const t = { id: "d1", docId: "d1", number: "TR-0044", date: "2026-12-07", fromGodownId: "g1", from: "Surat godown", toGodownId: "g2", to: "Shop", items: 4, qty: 180, status: "transit" };
  await page.route("**/teams/t1/stock/transfers/d1/receive", (r) => { received = true; return r.fulfill({ json: { ...t, status: "received" } }); });
  await page.route("**/teams/t1/stock/transfers?*", (r) => r.fulfill({ json: [t] }));
  await page.goto("/app/transfers");
  await expect(page.getByRole("cell", { name: "TR-0044", exact: true })).toBeVisible();
  await clean(page);
  await page.getByRole("button", { name: "Receive", exact: true }).click();
  await expect.poll(() => received).toBe(true);
  await page.goto("/app/transfers/new");
  const dlg = page.getByRole("dialog", { name: "New transfer" });
  await dlg.getByRole("button", { name: /^To godown(: |$)/ }).click();
  await dlg.getByRole("option", { name: "Surat godown", exact: true }).click();
  await page.getByRole("button", { name: "Save transfer" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "two different godowns" })).toBeVisible();
});

test("stock count: enter a counted quantity and apply the differences", async ({ page }) => {
  await boot(page);
  const line = { variantId: "v1", sku: "K1", name: "Cotton Poplin Dobby", colour: "Indigo", size: "58", category: "Cotton", rolls: ["R-10421"], system: 90, counted: null as number | null, unit: "m" };
  const detail = () => ({ id: "c1", number: "SC-0001", godownId: "g1", godown: "Surat godown", status: "open", note: "", createdAt: "2026-12-07T00:00:00Z", counted: line.counted === null ? 0 : 1, total: 1, lines: [line] });
  await page.route("**/teams/t1/stock/counts", (r) => r.fulfill({ json: [{ ...detail(), lines: undefined }] }));
  await page.route("**/teams/t1/stock/counts/c1", (r) => r.fulfill({ json: detail() }));
  await page.route("**/teams/t1/stock/counts/c1/line", (r) => { line.counted = r.request().postDataJSON().counted; return r.fulfill({ json: detail() }); });
  let posted = false;
  await page.route("**/teams/t1/stock/counts/c1/post", (r) => { posted = true; return r.fulfill({ json: { ...detail(), status: "posted" } }); });
  await page.goto("/app/stock-count");
  await page.getByLabel("Counted for Cotton Poplin Dobby, Indigo 58").fill("84");
  await page.getByLabel("Counted for Cotton Poplin Dobby, Indigo 58").blur();
  await expect(page.getByText("-6 m")).toBeVisible();
  await clean(page);
  await page.getByRole("button", { name: "Review 1 difference" }).click();
  const dlg = page.getByRole("dialog", { name: "Review before applying" });
  await expect(dlg.getByRole("cell", { name: "-6 m" })).toBeVisible();
  expect(posted).toBe(false); // the stock changes only after the review
  await dlg.getByRole("button", { name: "Confirm and change the stock" }).click();
  await expect.poll(() => posted).toBe(true);
});

const setOf = (o: object = {}) => ({ id: "st1", name: "Kurti set", rule: "per_colour", qtyEach: 1, archived: false, bundles: 2, made: 4, colours: [{ id: "c1", name: "Red", hex: null }, { id: "c2", name: "Blue", hex: null }], sizes: [{ id: "s1", name: "M" }, { id: "s2", name: "L" }], overrides: [], pieces: [{ productId: "pr1", designNo: "CP-1", name: "Kurti", qty: 1, price: 500 }], ...o });
const pv = (id: string, sizeId: string, size: string, colourId: string, colour: string) => ({ id, sizeId, size, colourId, colour, archived: false, stock: 0 });
const design = { id: "pr1", designNo: "CP-1", name: "Cotton", mrp: 100, variants: [pv("a", "s1", "M", "c1", "Red"), pv("b", "s1", "M", "c2", "Blue"), pv("c", "s2", "L", "c1", "Red")] };

test("sets and bundles: the sets tab comes first with what each set makes; bundles say when there are none", async ({ page }) => {
  await boot(page);
  await page.route("**/teams/t1/sets", (r) => r.fulfill({ json: [setOf()] }));
  await page.route("**/teams/t1/bundles", (r) => r.fulfill({ json: [] }));
  await page.goto("/app/bundles");
  await expect(page.getByRole("tab", { name: "Bundles (0)" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Sets (1)" })).toHaveAttribute("aria-selected", "true"); // Sets come first
  expect(await page.getByRole("tab").allTextContents()).toEqual(["Sets (1)", "Bundles (0)"]);
  await expect(page.getByRole("cell", { name: /Kurti set$/ })).toBeVisible();
  await expect(page.getByText("2 · one colour, all sizes")).toBeVisible();
  await clean(page);
  await page.getByRole("tab", { name: /^Bundles/ }).click();
  await expect(page.getByText(/^No bundles yet\./)).toBeVisible();
});

test("make bundle by hand: one size across colours, each with its own number of pieces", async ({ page }) => {
  await boot(page);
  let sent: Record<string, unknown> = {};
  await page.route("**/teams/t1/bundles", (r) => { if (r.request().method() === "POST") { sent = r.request().postDataJSON(); return r.fulfill({ status: 201, json: [] }); } return r.fulfill({ json: [] }); });
  await page.route("**/teams/t1/sets", (r) => r.fulfill({ json: [] }));
  await page.route("**/teams/t1/products?*", (r) => r.fulfill({ json: { items: [design], nextCursor: null } }));
  await page.route("**/teams/t1/products/pr1", (r) => r.fulfill({ json: design }));
  await page.goto("/app/bundles");
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "New bundle by hand" }).click();
  await page.getByLabel("Bundle name").fill("M all colours");
  for (const n of [1, 2]) {
    await page.getByLabel(`Piece ${n}`, { exact: true }).fill("CP");
    await page.getByRole("option", { name: /CP-1/ }).click();
    await expect(page.getByRole("button", { name: /^Colour(: |$)/ })).toHaveCount(n);
  }
  await page.getByRole("button", { name: /^Colour(: |$)/ }).nth(1).click();
  await page.getByRole("option", { name: "Blue", exact: true }).click();
  await page.getByLabel("Qty", { exact: true }).nth(0).fill("2");
  await page.getByLabel("Qty", { exact: true }).nth(1).fill("3");
  await expect(page.getByText(/5 pieces in one bundle/)).toBeVisible();
  await page.getByRole("button", { name: "Create bundle" }).click();
  await expect.poll(() => sent).toMatchObject({ name: "M all colours", items: [{ productId: "pr1", sizeId: "s1", colourId: "c1", qty: 2 }, { productId: "pr1", sizeId: "s1", colourId: "c2", qty: 3 }] });
});

test("new set: one size, all colours makes a bundle per size", async ({ page }) => {
  await boot(page);
  let sent: Record<string, unknown> = {};
  await page.route("**/teams/t1/sets", (r) => { if (r.request().method() === "POST") { sent = r.request().postDataJSON(); return r.fulfill({ status: 201, json: [setOf()] }); } return r.fulfill({ json: [] }); });
  await page.route("**/teams/t1/bundles", (r) => r.fulfill({ json: [] }));
  await page.route("**/teams/t1/masters/sizes", (r) => r.fulfill({ json: [{ id: "s1", name: "M" }] }));
  await page.route("**/teams/t1/masters/colours", (r) => r.fulfill({ json: [{ id: "c1", name: "Red" }, { id: "c2", name: "Blue" }] }));
  await page.route("**/teams/t1/products?*", (r) => r.fulfill({ json: { items: [design], nextCursor: null } }));
  await page.route("**/teams/t1/products/pr1", (r) => r.fulfill({ json: design }));
  await page.goto("/app/bundles/sets/new");
  await page.getByLabel("Set name").fill("Cotton set");
  await page.getByRole("button", { name: "One size, all colours" }).click();
  await page.getByLabel("Piece 1", { exact: true }).fill("CP");
  await page.getByRole("option", { name: /CP-1/ }).click();
  for (const b of ["M", "Red", "Blue"]) await page.getByRole("button", { name: b, exact: true }).click();
  await expect(page.getByText("Makes 1 bundle, each with 2 pieces (1 piece × 2 colours × 1 set).")).toBeVisible();
  await page.getByRole("button", { name: "Create set and bundles" }).click();
  await expect.poll(() => sent).toMatchObject({ name: "Cotton set", rule: "per_size", qtyEach: 1, colourIds: ["c1", "c2"], sizeIds: ["s1"], pieces: [{ productId: "pr1", qty: 1, price: 100 }] });
});

test("custom bundle from a set: any mix of colours and sizes, filled in one go", async ({ page }) => {
  await boot(page);
  let sent: Record<string, unknown> = {};
  await page.route("**/teams/t1/sets", (r) => r.fulfill({ json: [setOf()] }));
  await page.route("**/teams/t1/bundles", (r) => r.fulfill({ json: [] }));
  await page.route("**/teams/t1/sets/st1/custom", (r) => { sent = r.request().postDataJSON(); return r.fulfill({ status: 201, json: [] }); });
  await page.goto("/app/bundles");
  await expect(page.getByRole("tab", { name: "Sets (1)" })).toBeVisible();
  const direct = page.getByRole("button", { name: "Custom bundle from a set" });
  if (await direct.isVisible()) await direct.click();
  else { await page.getByRole("button", { name: "More actions" }).click(); await page.getByRole("menuitem", { name: "Custom bundle from a set" }).click(); } // phones keep it in the More menu
  await page.getByRole("dialog").getByRole("button", { name: /Kurti set/ }).click();
  await page.getByLabel("Bundle name").fill("Everything");
  await page.getByRole("button", { name: "Fill all" }).click();
  await page.getByLabel("Blue L sets").fill("");
  await expect(page.getByText("3 sets = 3 pieces in one bundle.")).toBeVisible();
  await page.getByRole("button", { name: "Build bundle" }).click();
  await expect.poll(() => sent).toEqual({ name: "Everything", cells: [{ colourId: "c1", sizeId: "s1", sets: 1 }, { colourId: "c1", sizeId: "s2", sets: 1 }, { colourId: "c2", sizeId: "s1", sets: 1 }] });
});

test("a bundle opens from the list, shows each piece's stock and adds stock in place", async ({ page }) => {
  await boot(page);
  let sent: Record<string, unknown> = {};
  await page.route("**/teams/t1/sets", (r) => r.fulfill({ json: [] }));
  await page.route("**/teams/t1/bundles", (r) => r.fulfill({ json: [{ id: "b1", productId: "pr1", designNo: "B1903", colourId: null, name: "111", archived: false, price: null, extra: [], items: [{ productId: "pr1", piece: "Kurti", price: 250, sizeId: "s1", size: "S", colourId: null, colour: "", qty: 2 }], onHand: [], imageUrl: null, thumbUrl: null, lqip: null }] }));
  await page.route("**/teams/t1/products/pr1", (r) => r.fulfill({ json: { id: "pr1", designNo: "B1903", name: "Kurti", variants: [{ id: "va", sizeId: "s1", size: "S", colourId: null, colour: null, archived: false, stock: 0 }] } }));
  await page.route("**/teams/t1/masters/godowns", (r) => r.fulfill({ json: [{ id: "g1", name: "Surat godown", archived: false }] }));
  await page.route("**/teams/t1/stock/adjust", (r) => { sent = r.request().postDataJSON(); return r.fulfill({ status: 201, json: {} }); });
  await page.goto("/app/bundles");
  await page.getByRole("tab", { name: /^Bundles/ }).click();
  await expect(page.getByRole("cell", { name: "₹500" })).toBeVisible(); // the pieces added up
  await page.locator("tbody tr").filter({ hasText: "111" }).getByText("Kurti").click();
  await expect(page).toHaveURL(/\/app\/bundles\/b1$/);
  await expect(page.getByText("short by 2")).toBeVisible();
  const pill = page.getByRole("button", { name: /update stock for Kurti\s+S/ });
  await pill.click();
  await page.getByLabel("How many to add").fill("20");
  await page.getByRole("button", { name: "Save stock" }).click();
  await expect(pill).toContainText("20");
  await expect(page.getByText("short by 2")).toHaveCount(0);
  expect(sent).toMatchObject({ godownId: "g1", lines: [{ variantId: "va", qty: 20 }] });
});

test("bundles show as a photo grid, and a photo can be added", async ({ page }) => {
  await boot(page);
  let b = [{ id: "b1", productId: "pr1", designNo: "B1903", colourId: null, name: "111 set", archived: false, price: null, extra: [], items: [{ productId: "pr1", piece: "Kurti", price: 250, sizeId: "s1", size: "S", colourId: null, colour: "", qty: 2 }], onHand: [{ godownId: "g1", qty: 3 }], imageUrl: null as string | null, thumbUrl: null as string | null, lqip: null }];
  let uploaded = "";
  await page.route("**/teams/t1/bundles", (r) => r.fulfill({ json: b }));
  await page.route("**/teams/t1/sets", (r) => r.fulfill({ json: [] }));
  await page.route("**/teams/t1/products/pr1", (r) => r.fulfill({ json: design }));
  await page.route("**/teams/t1/bundles/b1/image", (r) => { uploaded = r.request().headers()["content-type"] ?? ""; b = [{ ...b[0]!, imageUrl: "/img/x/large", thumbUrl: "/img/x/thumb" }]; return r.fulfill({ status: 201, json: { imageUrl: "/img/x/large", thumbUrl: "/img/x/thumb", lqip: "" } }); });
  await page.goto("/app/bundles");
  await page.getByRole("tab", { name: /^Bundles/ }).click();
  const filters = page.getByRole("button", { name: /^Filters/ });
  if (await filters.isVisible()) await filters.click(); // phones keep the view switch behind the Filters button
  await page.getByRole("button", { name: "Photo grid" }).click();
  const card = page.locator(".pcd").filter({ has: page.getByRole("link", { name: "111 set" }) });
  await expect(card.getByText("111 set")).toBeVisible();
  await expect(card.getByText("3 made")).toBeVisible();
  await expect(card.locator(".nophoto-ico")).toBeVisible(); // no photo yet: a plain picture icon
  for (const b of ["Make bundles", "Open bundles", "Delete"]) await expect(card.getByRole("button", { name: b })).toBeVisible(); // actions sit on the card, not in a hidden menu
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  await page.getByLabel("Add photo for 111 set").setInputFiles({ name: "b.png", mimeType: "image/png", buffer: png });
  await expect.poll(() => uploaded).toContain("image/");
  await expect(page.getByLabel("Change photo for 111 set")).toHaveCount(1);
});
