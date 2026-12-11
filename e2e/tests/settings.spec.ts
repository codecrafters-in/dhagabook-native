import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// Settings screens (hub, company, masters, numbering, users, roles, connections). API mocked; real rules are proven by the API integration tests.
const tokenPair = { accessToken: "a", refreshToken: "r", expiresIn: 900 };
const it = (id: string, name: string, extra: object = {}) => ({ id, name, sort: 0, archived: false, ...extra });
const MASTERS: Record<string, object[]> = {
  sizes: ["36 inch", "44 inch", "58 inch", "60 inch", "2.5 m", "Free size"].map((n, i) => it(`z${i}`, n)),
  colours: [["Indigo", "#3B4A9E"], ["Sky blue", "#86AEDB"], ["Wine", "#8A2E4B"], ["Natural", "#DDD0B6"], ["Teal", "#2C7A6C"]].map(([n, hex], i) => it(`c${i}`, n!, { hex })),
  categories: ["Cotton", "Rayon", "Linen", "Silk", "Khadi", "Blended", "Readymade"].map((n, i) => it(`k${i}`, n)),
  units: [["Meter", "m", "Fabric", "1 m"], ["Roll", "roll", "Fabric rolls", "Meters set per roll"], ["Piece", "pc", "Ready-made, bundles", "1 pc"], ["Kilogram", "kg", "Yarn, dye", "1 kg"]].map(([n, code, usedFor, convertsTo], i) => it(`u${i}`, n!, { code, usedFor, convertsTo })),
  taxes: [0, 5, 12, 18].map((r, i) => it(`t${i}`, `GST ${r}%`, { rate: r })),
  terms: [it("p0", "Cash", { days: 0, earlyDiscountPct: 0, earlyDiscountDays: 0, onAgent: false }), it("p1", "15 days", { days: 15, earlyDiscountPct: 0, earlyDiscountDays: 0, onAgent: false }),
    it("p2", "30 days", { days: 30, earlyDiscountPct: 2, earlyDiscountDays: 10, onAgent: false }), it("p3", "45 days", { days: 45, earlyDiscountPct: 0, earlyDiscountDays: 0, onAgent: false }),
    it("p4", "After agent collection", { days: 0, earlyDiscountPct: 0, earlyDiscountDays: 0, onAgent: true })],
  godowns: [it("g0", "Surat godown", { kind: "godown", city: "Surat", inCharge: "Imran Khan" }), it("g1", "Main shop", { kind: "shop", city: "Surat", inCharge: "Ravi Patel" }), it("g2", "Mumbai agent stock", { kind: "agent", city: "Mumbai", inCharge: "Vikas Jain" })],
};
const company = { legalName: "Shree Ganesh Textiles", gstin: "24ABCDE1234F1Z5", address: "Shop 214, Millennium Textile Market, Ring Road, Surat 395002, Gujarat", city: "", state: "", pincode: "", phone: "+91 98XXX XXXXX", email: "accounts@shreeganesh.example", fyStartMonth: 4,
  tradeName: "Shree Ganesh Textiles", pan: "ABCDE1234F", bankName: "State Bank of India", bankHolder: "Shree Ganesh Textiles", bankAccount: "1234", bankIfsc: "SBIN0000123", upiId: "shreeganesh@upi", booksLockedTill: "2026-03-31" };
const series = [["invoice", "INV-", 453, true], ["challan", "CH-", 221, true], ["order", "SO-", 138, false], ["purchase_order", "PO-", 77, false], ["credit_note", "CN-", 9, true], ["receipt", "RC-", 312, true]]
  .map(([docType, p, next, resetFy], i) => ({ id: `n${i}`, docType, book: "gst", pattern: `${p}{####}`, resetFy, next, preview: `${p}${String(next).padStart(4, "0")}` }));
const PREFS: Record<string, object> = {
  branding: { logo: null, template: "modern", showPhotos: false, showUpiQr: true, showTerms: true, invoicePaper: "A4", challanPaper: "A5 landscape", thermal: "3 inch", labelSize: "50 x 25 mm", footerNote: "Goods once sold will not be taken back. Subject to Surat jurisdiction." },
  attributes: { details: ["GSM", "Weave", "Count", "Season", "Finish"] }, units: { trackRolls: true, cutLength: true }, taxes: { priceBasedFivePct: true, showTaxSeparate: true },
  roles: { hidePurchasePrice: true, discountCap: true, approveOldEdits: false }, language: { appLanguage: "en", invoiceLanguage: "English", itemNameAlso: "ગુજરાતી" },
  printers: { list: [{ name: "TSC TE244 (USB)", useFor: "Barcode and QR labels", paper: "50 x 25 mm roll" }, { name: "HP LaserJet", useFor: "Invoices and challans", paper: "A4" }], barcodeType: "Code 128", labelShow: "Name, color, price", perRow: 1 },
  einvoice: { portalUser: "", autoCreate: false, ewayAbove50k: true, printQr: true },
  whatsapp: { number: "", sendOnConfirm: true, remindBefore: true, remindBeforeDays: 2, remindOverdue: true, overdueEveryDays: 7, thankAfterPayment: true }, backup: { weeklyEmail: true },
};
const users = [
  { id: "u", kind: "member", name: "Asha", email: "asha@example.com", phone: "", role: "owner", godown: "All", lastSeen: new Date().toISOString(), status: "Active" },
  { id: "i1", kind: "invite", name: "Vikas Jain", email: "vikas@example.com", phone: "+91 95XXX XXXXX", role: "staff", godown: "Mumbai agent stock", lastSeen: null, status: "Invited" },
];

const wa: { status: { connected: boolean; displayNumber: string; verifiedName: string; sentThisMonth: number; recent: never[] }; calls: string[] } = { status: { connected: false, displayNumber: "", verifiedName: "", sentThisMonth: 0, recent: [] }, calls: [] };
async function boot(page: Page, role: string) {
  await page.addInitScript((t) => localStorage.setItem("dhagabook.tokens", JSON.stringify(t)), tokenPair);
  await page.route("**/auth/me", (r) => r.fulfill({ json: { userId: "u", email: "asha@example.com", emailVerified: true, teamId: "t1" } }));
  await page.route("**/teams", (r) => r.fulfill({ json: [{ id: "t1", name: "Shree Ganesh Textiles", role, ch: false, chManager: false }] }));
  await page.route("**/teams/t1/masters/**", (r) => {
    const u = new URL(r.request().url()), parts = u.pathname.split("/"), usage = parts.at(-1) === "usage", kind = usage ? parts.at(-2)! : parts.at(-1)!;
    if (r.request().method() !== "GET") return r.fulfill({ status: 201, json: it("new", "New") });
    if (usage) return r.fulfill({ json: Object.fromEntries((MASTERS[kind] ?? []).map((x, i) => [(x as { id: string }).id, kind === "godowns" ? 3140000 : 10 + i])) });
    r.fulfill({ json: MASTERS[kind] ?? [] });
  });
  await page.route("**/teams/t1/prefs/*", (r) => r.fulfill({ json: PREFS[new URL(r.request().url()).pathname.split("/").at(-1)!] ?? {} }));
  await page.route("**/teams/t1/whatsapp/status", (r) => r.fulfill({ json: wa.status }));
  await page.route("**/teams/t1/whatsapp/connection", (r) => { wa.calls.push(`${r.request().method()} ${JSON.stringify(r.request().postDataJSON() ?? null)}`); wa.status = r.request().method() === "PUT" ? { connected: true, displayNumber: "+1 555 000 111", verifiedName: "Test Textiles", sentThisMonth: 0, recent: [] } : { connected: false, displayNumber: "", verifiedName: "", sentThisMonth: 0, recent: [] }; return r.fulfill({ json: wa.status }); });
  await page.route("**/teams/t1/whatsapp/test", (r) => { wa.calls.push(`TEST ${JSON.stringify(r.request().postDataJSON())}`); return r.fulfill({ json: wa.status }); });
  await page.route("**/teams/t1/company", (r) => r.fulfill({ json: company }));
  await page.route("**/teams/t1/numbering", (r) => r.fulfill({ json: series }));
  await page.route("**/teams/t1/users", (r) => r.fulfill(r.request().method() === "POST" ? { status: 201, json: { users, link: "https://app.example/invite?token=abc123", mailed: false } } : { json: users }));
}
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);

test("hub shows the six groups and every settings tile", async ({ page }) => {
  await boot(page, "owner");
  await page.goto("/app/settings");
  await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
  await expect(page.getByText("Set up once. Your Dhagabook team can help with anything here.")).toBeVisible();
  for (const g of ["Business", "Stock and products", "Money", "People and access", "Connections", "Account"]) await expect(page.getByRole("heading", { name: g, exact: true })).toBeVisible();
  for (const t of ["Company details", "Logo and print look", "Numbering", "Godowns and shops", "Categories and options", "Units", "Taxes and GST rates", "Payment terms", "Users", "Roles and access", "e-Invoice and e-way", "WhatsApp number", "Printers", "Import and backup", "Plan and billing", "Bank and cash accounts", "Security and sessions", "Notifications", "Barcode and QR labels"])
    await expect(page.locator(".set-row", { hasText: t })).toBeVisible();
  await page.locator(".set-row", { hasText: "Company details" }).click();
  await expect(page.getByRole("heading", { name: "Company details" })).toBeVisible({ timeout: 20000 });
});

test("hub search narrows the tiles by name or description", async ({ page }) => {
  await boot(page, "owner");
  await page.goto("/app/settings");
  await page.getByPlaceholder(/Search settings/).fill("logo");
  await expect(page.locator(".set-row", { hasText: "Logo and print look" })).toBeVisible();
  await expect(page.locator(".set-row", { hasText: "Units" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Books/ })).toHaveCount(0);
});

test("company details has every field of the design and saves", async ({ page }) => {
  await boot(page, "owner");
  let saved: Record<string, unknown> | undefined;
  await page.route("**/teams/t1/company", (r) => { if (r.request().method() === "PUT") { saved = r.request().postDataJSON(); return r.fulfill({ json: saved }); } return r.fulfill({ json: company }); });
  await page.goto("/app/settings/company");
  for (const l of ["Business name", "Trade name", "GSTIN", "PAN", "Phone", "Email", "Address", "Bank", "Account holder", "Account number", "IFSC", "UPI ID", "Year starts", "Books locked till"]) await expect(page.getByLabel(l, { exact: true })).toBeVisible();
  for (const h of ["Business", "Bank for invoices", "Financial year"]) await expect(page.locator(".set-body").getByRole("heading", { name: h, exact: true })).toBeVisible();
  await page.getByLabel("PAN", { exact: true }).fill("AAAPA1234A");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  expect(saved).toMatchObject({ pan: "AAAPA1234A", bankIfsc: "SBIN0000123", upiId: "shreeganesh@upi" });
});

test("categories and options shows the seeded lists", async ({ page }) => {
  await boot(page, "owner");
  await page.goto("/app/settings/attributes");
  for (const c of ["Cotton", "Rayon", "Linen", "Silk", "Khadi", "Blended", "Readymade"]) await expect(page.locator(".set-li", { hasText: c })).toBeVisible();
  await expect(page.locator(".set-li", { hasText: "Cotton" })).toContainText("10 products");
  for (const c of ["Indigo", "Sky blue", "Wine", "Natural", "Teal"]) await expect(page.locator(".set-chip", { hasText: c })).toBeVisible();
  for (const s of ["36 inch", "44 inch", "58 inch", "60 inch", "2.5 m", "Free size"]) await expect(page.locator(".set-tag", { hasText: s })).toBeVisible();
  for (const d of ["GSM", "Weave", "Count", "Season", "Finish"]) await expect(page.locator(".set-tag", { hasText: d })).toBeVisible();
  await expect(page.getByLabel("New color")).toHaveAttribute("placeholder", "Type a color and press add");
  await page.getByRole("button", { name: "Add category" }).click();
  await expect(page.getByRole("dialog", { name: "Add category" })).toBeVisible();
});

test("units, taxes, payment terms and godowns match the design", async ({ page }) => {
  await boot(page, "owner");
  await page.goto("/app/settings/units");
  await expect(page.getByRole("row", { name: /Roll roll Fabric rolls Meters set per roll/ })).toBeVisible();
  await expect(page.getByRole("switch", { name: "Sell by cut length" })).toHaveAttribute("aria-checked", "true");
  await page.goto("/app/settings/taxes");
  await expect(page.getByRole("row", { name: /GST 5% 5% CGST 2.5% \+ SGST 2.5% 11 products Active/ })).toBeVisible();
  await expect(page.getByRole("row", { name: /GST 0% 0% Nil rated/ })).toBeVisible();
  await page.getByRole("button", { name: "Add tax rate" }).click();
  const dlg = page.getByRole("dialog", { name: "Add tax rate" });
  for (const l of ["Name", "Rate", "HSN code default", "Applies to"]) await expect(dlg.getByLabel(l, { exact: true })).toBeVisible();
  await expect(dlg.getByText("Split into CGST and SGST for same state, IGST for other states")).toBeVisible();
  await page.goto("/app/settings/terms");
  await expect(page.getByRole("row", { name: /30 days 30 days after invoice 2% if paid in 10 days/ })).toBeVisible();
  await expect(page.getByRole("row", { name: /After agent collection When agent collects/ })).toBeVisible();
  await page.goto("/app/settings/godowns");
  await expect(page.getByRole("row", { name: /Surat godown Godown Surat Imran Khan ₹31,40,000 Active/ })).toBeVisible();
  await expect(page.getByRole("row", { name: /Mumbai agent stock Agent Mumbai/ })).toBeVisible();
});

test("numbering shows prefix, next number and the looks-like preview", async ({ page }) => {
  await boot(page, "owner");
  let patch: unknown;
  await page.route("**/teams/t1/numbering/n0", (r) => { patch = r.request().postDataJSON(); return r.fulfill({ json: series[0] }); });
  await page.goto("/app/settings/numbering");
  await expect(page.getByRole("row", { name: /Invoice.*INV-0453.*Yes/ })).toBeVisible();
  await expect(page.getByLabel("Next number for Sales order")).toHaveValue("0138");
  await page.getByLabel("Prefix for Invoice").fill("TAX-");
  await page.getByLabel("Prefix for Invoice").blur();
  await expect.poll(() => patch).toEqual({ pattern: "TAX-{####}" });
  await expect(page.getByText("GST law needs invoice numbers in a running sequence. Gaps are flagged for you.")).toBeVisible();
});

test("users and roles pages", async ({ page }) => {
  await boot(page, "owner");
  await page.goto("/app/settings/users");
  await expect(page.getByText("People who can sign in to Shree Ganesh Textiles")).toBeVisible();
  await expect(page.getByRole("row", { name: /Asha \(you\).*Owner.*All.*Now.*Active/ })).toBeVisible();
  await expect(page.getByRole("row", { name: /Vikas Jain.*Godown keeper.*Mumbai agent stock.*Invited/ })).toBeVisible();
  await page.getByRole("button", { name: "Add user" }).click();
  for (const l of ["Name", "Mobile number", "Role", "Godown access"]) await expect(page.getByRole("dialog").getByLabel(l, { exact: true })).toBeVisible();
  // Typing a whole number or address must not jump the cursor back to Name after each character.
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel("Name", { exact: true }).fill("Maitrik");
  await dlg.getByLabel("Mobile number").pressSequentially("9876543210");
  await dlg.getByLabel("Email").pressSequentially("maitrik@example.com");
  await expect(dlg.getByLabel("Mobile number")).toHaveValue("9876543210");
  await expect(dlg.getByLabel("Email")).toHaveValue("maitrik@example.com");
  await page.getByRole("button", { name: "Send invite" }).click();
  const ready = page.getByRole("dialog", { name: "Invite ready" });
  await expect(ready.getByText(/No email was sent/)).toBeVisible();
  await expect(ready.getByLabel("Invite link")).toHaveValue("https://app.example/invite?token=abc123");
  await expect(ready.getByRole("link", { name: "Send on WhatsApp" })).toHaveAttribute("href", /^https:\/\/wa\.me\/919876543210\?text=/);
  await ready.getByRole("button", { name: "Done" }).click();
  await page.goto("/app/settings/roles");
  await expect(page.getByRole("row", { name: /Sales and invoices Full Full Own only No access/ })).toBeVisible();
  await expect(page.getByRole("row", { name: /Settings and users Full No access No access No access/ })).toBeVisible();
  await expect(page.getByRole("switch", { name: "Ask owner to approve edits to old invoices" })).toHaveAttribute("aria-checked", "false");
  await expect(page.getByRole("button", { name: "Add role" })).toBeDisabled();
});

test("integrations are saved but clearly marked not connected", async ({ page }) => {
  await boot(page, "owner");
  for (const [p, h] of [["einvoice", "GST portal connection"], ["whatsapp", "Connection"], ["printers", "Label defaults"]] as const) {
    await page.goto(`/app/settings/${p}`);
    await expect(page.getByRole("heading", { name: h, exact: true })).toBeVisible();
    await expect(page.getByText("Not connected").first()).toBeVisible();
  }
  await page.goto("/app/settings/whatsapp");
  await expect(page.getByText("Every 7 days")).toBeVisible();
  await expect(page.getByText("Open a test chat", { exact: true })).not.toHaveAttribute("href", /.+/);
  await page.getByLabel("WhatsApp number").fill("098765 43210");
  await expect(page.getByText("Opens chat with +919876543210")).toBeVisible();
  await expect(page.getByRole("link", { name: "Open a test chat" })).toHaveAttribute("href", /^https:\/\/wa\.me\/919876543210\?text=/);
  await page.goto("/app/settings/import");
  await expect(page.getByRole("link", { name: "Import products" })).toHaveAttribute("href", "/app/products/import");
  await expect(page.getByRole("link", { name: "Import parties" })).toHaveAttribute("href", "/app/parties/import");
  await page.goto("/app/settings/branding");
  for (const t of ["Classic", "Modern", "Simple", "With photos"]) await expect(page.getByRole("button", { name: t })).toBeVisible();
  await expect(page.getByLabel("Invoice footer note")).toHaveValue(/Subject to Surat jurisdiction/);
  await page.goto("/app/settings/import");
  await expect(page.getByRole("button", { name: "Export all invoices" })).toBeVisible();
});

test("a blocked delete shows the reason from the server", async ({ page }) => {
  await boot(page, "owner");
  await page.route("**/teams/t1/masters/units/u0", (r) => r.fulfill({ status: 409, json: { message: '"Meter" is used by products. Archive it instead so it can no longer be picked.' } }));
  await page.goto("/app/settings/units");
  await page.getByRole("button", { name: "Delete Meter" }).click();
  await expect(page.locator("p[role=alert]")).toContainText("Archive it instead");
});

test("staff has no Settings menu and cannot open settings", async ({ page }) => {
  await boot(page, "staff");
  await page.goto("/app/settings/company");
  await expect(page.getByText("You do not have access to settings.")).toBeVisible();
});

test("settings screens fit the phone width and pass axe", async ({ page }) => {
  test.setTimeout(90_000);
  await boot(page, "owner");
  for (const p of ["", "/company", "/attributes", "/taxes", "/numbering", "/users", "/roles", "/branding", "/whatsapp"]) {
    await page.goto(`/app/settings${p}`);
    await page.waitForLoadState("load"); await expect(page.getByRole("heading").first()).toBeVisible();
    expect(await overflow(page), p).toBe(false);
    const bad = (await new AxeBuilder({ page }).exclude(".side").exclude(".tabbar").analyze()).violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(bad, p).toEqual([]);
  }
});

test("WhatsApp: connect with the Phone number ID and token, send a test message, disconnect", async ({ page }) => {
  await boot(page, "owner");
  wa.calls.length = 0; wa.status = { connected: false, displayNumber: "", verifiedName: "", sentThisMonth: 0, recent: [] };
  await page.goto("/app/settings/whatsapp");
  await expect(page.getByText("Not connected").first()).toBeVisible();
  const connect = page.getByRole("button", { name: "Connect WhatsApp" });
  await expect(connect).toBeDisabled();
  await page.getByLabel("Phone number ID").fill("555000111");
  await page.getByLabel("Access token").fill("EAAtesttoken0123456789abcdef");
  await connect.click();
  await expect(page.getByText(/Sending from/)).toContainText("+1 555 000 111");
  expect(wa.calls[0]).toBe('PUT {"phoneNumberId":"555000111","token":"EAAtesttoken0123456789abcdef"}');
  await expect(page.getByLabel("Access token")).toHaveCount(0); // the token is never shown again
  await page.getByLabel("Send a test message to").fill("098765 43210");
  await expect(page.getByText("Goes to +919876543210")).toBeVisible();
  // the buttons line up with the number box, not with the hint under it
  const box = await page.getByLabel("Send a test message to").boundingBox(), btn = await page.getByRole("button", { name: "Send test message" }).boundingBox();
  if (page.viewportSize()!.width > 700) expect(Math.abs((btn!.y + btn!.height / 2) - (box!.y + box!.height / 2))).toBeLessThan(8);
  await page.getByRole("button", { name: "Send test message" }).click();
  await expect(page.getByText(/Test message sent/)).toBeVisible();
  expect(wa.calls[1]).toBe('TEST {"to":"098765 43210"}');
  await page.getByRole("button", { name: "Disconnect" }).click();
  await expect(page.getByRole("button", { name: "Connect WhatsApp" })).toBeVisible();
});

test("there is no language menu anywhere: English only", async ({ page }) => {
  await boot(page, "owner");
  await page.goto("/app");
  await expect(page.getByRole("button", { name: /change language/ })).toHaveCount(0);
  await page.goto("/app/settings");
  await expect(page.getByText("Language", { exact: true })).toHaveCount(0);
});
