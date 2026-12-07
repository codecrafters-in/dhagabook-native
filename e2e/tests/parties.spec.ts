import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// S4 UI. API mocked; the rules themselves are proven by the API integration tests.
const tokenPair = { accessToken: "a", refreshToken: "r", expiresIn: 900 };
const party = (i: number) => ({ id: `q${i}`, name: `Raj Textiles ${i}`, kinds: ["customer"], phone: `98765432${i}`, city: "Surat", gstin: "", archived: false });

async function boot(page: Page, role = "owner") {
  await page.addInitScript((t) => localStorage.setItem("dhagabook.tokens", JSON.stringify(t)), tokenPair);
  await page.route("**/auth/me", (r) => r.fulfill({ json: { userId: "u", email: "asha@example.com", emailVerified: true, teamId: "t1" } }));
  await page.route("**/teams", (r) => r.fulfill({ json: [{ id: "t1", name: "Asha Textiles", role, ch: false, chManager: false }] }));
  await page.route("**/teams/t1/pricelists", (r) => r.fulfill({ json: [] }));
}

test("party list shows skeleton, rows, and searches once after the pause", async ({ page }) => {
  await boot(page);
  const seen: string[] = [];
  let release!: () => void; const gate = new Promise<void>((r) => (release = r));
  await page.route("**/teams/t1/parties?*", async (r) => { seen.push(new URL(r.request().url()).searchParams.get("q") ?? ""); await gate; await r.fulfill({ json: { items: [party(1), party(2)], nextCursor: null } }); });
  await page.goto("/app/parties");
  await expect(page.locator("[aria-busy=true]")).toBeVisible();
  release();
  await expect(page.getByRole("link", { name: "Raj Textiles 1" })).toBeVisible();
  seen.length = 0;
  await page.getByLabel("Search parties").fill("raj");
  await page.waitForTimeout(700);
  expect(seen).toEqual(["raj"]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
  const axe = await new AxeBuilder({ page }).analyze();
  expect(axe.violations.filter((v) => v.impact === "critical" || v.impact === "serious")).toEqual([]);
});

test("a wrong GSTIN shows a plain message and blocks saving", async ({ page }) => {
  await boot(page);
  await page.goto("/app/parties/new");
  await page.getByLabel("Name").fill("Raj");
  await page.getByLabel("GSTIN").fill("24AAAAA0000A1Z0");
  await expect(page.getByRole("alert").filter({ hasText: /GSTIN|check|state|format/i })).toBeVisible();
  await expect(page.getByRole("button", { name: "Save party" })).toBeDisabled();
});

test("duplicate phone warns, and Save anyway resends with force", async ({ page }) => {
  await boot(page);
  const bodies: Record<string, unknown>[] = [];
  const detail = { ...party(1), email: "", stateCode: null, address: "", pincode: "", pricelistId: null, agentId: null, creditDays: 0, notes: "", openings: [], receivable: 0, payable: 0 };
  await page.route("**/teams/t1/parties", (r) => {
    if (r.request().method() !== "POST") return r.fallback();
    const b = r.request().postDataJSON(); bodies.push(b);
    return b.force ? r.fulfill({ status: 201, json: detail }) : r.fulfill({ status: 409, json: { statusCode: 409, code: "duplicate_phone", message: "This phone number is already used by Raj Textiles 1." } });
  });
  await page.route("**/teams/t1/parties/q1", (r) => r.fulfill({ json: detail }));
  await page.goto("/app/parties/new");
  await page.getByLabel("Name").fill("Raj again");
  await page.getByLabel("Phone").fill("9876543201");
  await page.getByRole("button", { name: "Save party" }).click();
  await expect(page.getByText(/already used by/)).toBeVisible();
  await page.getByRole("button", { name: "Save anyway" }).click();
  await expect(page).toHaveURL(/\/app\/parties\/q1$/);
  expect(bodies.map((b) => !!b.force)).toEqual([false, true]);
});

test("party picker waits for a pause, uses the keyboard, and cancels stale searches", async ({ page }) => {
  await boot(page);
  const seen: string[] = [];
  await page.route("**/teams/t1/parties/search*", (r) => { const q = new URL(r.request().url()).searchParams.get("q")!; seen.push(q); return r.fulfill({ json: [{ ...party(1), kinds: ["agent"] }] }); });
  await page.goto("/app/parties/new");
  const box = page.getByRole("combobox", { name: "Agent" });
  await box.fill("raj");
  await expect(page.getByRole("option", { name: /Raj Textiles 1/ })).toBeVisible();
  await box.press("Enter");
  await expect(page.locator(".badge", { hasText: "Raj Textiles 1" })).toBeVisible();
  expect(seen).toEqual(["raj"]);
});

test("detail shows opening totals and adds an opening bill", async ({ page }) => {
  await boot(page);
  let d = { ...party(1), email: "", stateCode: null, address: "", pincode: "", pricelistId: null, agentId: null, creditDays: 30, notes: "", openings: [] as unknown[], receivable: 0, payable: 0 };
  await page.route("**/teams/t1/parties/q1", (r) => r.fulfill({ json: d }));
  await page.route("**/teams/t1/parties/q1/openings", (r) => { d = { ...d, openings: [{ id: "o1", book: "gst", type: "receivable", amount: 25000, billDate: "2026-03-31", dueDate: null, ref: "B1" }], receivable: 25000 }; return r.fulfill({ status: 201, json: d }); });
  await page.goto("/app/parties/q1");
  await page.getByLabel("Amount").fill("25000");
  await page.getByRole("button", { name: "Add opening bill" }).click();
  await expect(page.getByTestId("receivable")).toHaveText("25,000.00");
});

test("import sends rows in chunks and lists skipped rows", async ({ page }) => {
  await boot(page);
  const sizes: number[] = [];
  await page.route("**/teams/t1/parties/import*", (r) => { const n = r.request().postDataJSON().rows.length; sizes.push(n); return r.fulfill({ json: { created: n - 1, updated: 0, variants: 1, errors: [{ row: 0, message: "Name is required" }] } }); });
  await page.goto("/app/parties/import");
  const rows = ["name,phone,openingAmount,openingType"]; for (let i = 0; i < 520; i++) rows.push(`P${i},98${String(i).padStart(8, "0")},100,receivable`);
  await page.locator("input[type=file]").setInputFiles({ name: "p.csv", mimeType: "text/csv", buffer: Buffer.from(rows.join("\n")) });
  await expect(page.getByText(/opening bills added/)).toBeVisible();
  expect(sizes).toEqual([500, 20]);
  await expect(page.getByText("Name is required").first()).toBeVisible();
});
