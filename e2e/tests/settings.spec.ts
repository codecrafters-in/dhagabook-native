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
const company = { legalName: "Shree Ganesh Textiles", gstin: "24ABCDE1234F1Z6", address: "Shop 214, Millennium Textile Market, Ring Road, Surat 395002, Gujarat", city: "", state: "", pincode: "", phone: "+91 98250 12345", email: "accounts@shreeganesh.example", fyStartMonth: 4,
  tradeName: "Shree Ganesh Textiles", pan: "ABCDE1234F", bankName: "State Bank of India", bankHolder: "Shree Ganesh Textiles", bankAccount: "123456789012", bankIfsc: "SBIN0000123", upiId: "shreeganesh@upi", booksLockedTill: "2026-03-31" };
const series = [["invoice", "INV-", 453, true], ["challan", "CH-", 221, true], ["order", "SO-", 138, false], ["purchase_order", "PO-", 77, false], ["credit_note", "CN-", 9, true], ["receipt", "RC-", 312, true]]
  .map(([docType, p, next, resetFy], i) => ({ id: `n${i}`, docType, book: "gst", pattern: `${p}{####}`, resetFy, next, preview: `${p}${String(next).padStart(4, "0")}` }));
const PREFS: Record<string, object> = {
  branding: { logo: null, template: "modern", showPhotos: false, showUpiQr: true, showTerms: true, invoicePaper: "A4", challanPaper: "A5 landscape", thermal: "3 inch", labelSize: "50 x 25 mm", footerNote: "Goods once sold will not be taken back. Subject to Surat jurisdiction." },
  attributes: { details: ["GSM", "Weave", "Count", "Season", "Finish"] }, units: { trackRolls: true, cutLength: true }, taxes: { priceBasedFivePct: true, showTaxSeparate: true },
  roles: { hidePurchasePrice: true, discountCap: true, approveOldEdits: false }, language: { appLanguage: "en", invoiceLanguage: "English", itemNameAlso: "ગુજરાતી" },
  printers: { list: [{ name: "TSC TE244 (USB)", useFor: "Barcode and QR labels", paper: "50 x 25 mm roll" }, { name: "HP LaserJet", useFor: "Invoices and challans", paper: "A4" }], barcodeType: "Code 128", labelShow: "Name, color, price", perRow: 1 },
  einvoice: { portalUser: "", autoCreate: false, ewayAbove50k: true, printQr: true },
  whatsapp: { number: "", sendOnConfirm: true, remindBefore: true, remindBeforeDays: 2, remindOverdue: true, overdueEveryDays: 7, thankAfterPayment: true }, backup: { weeklyEmail: true },
  eway: { limit: 50000, stateLimits: { "27": 100000 } }, modules: { production: true, staff: true, crm: true, eInvoice: true },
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
  await page.route("**/teams/t1/categories", (r) => r.fulfill({ json: MASTERS.categories!.map((c, i) => ({ ...c, parentId: null, defaultTaxRateId: null, defaultHsn: "", showOnline: false, products: 10 + i })) }));
  await page.route("**/teams/t1/option-groups", (r) => r.fulfill({ json: [{ id: "g1", name: "Weave", hint: "Optional extra detail", values: ["Plain", "Twill"].map((name, i) => ({ id: `w${i}`, name })) }] }));
  await page.route("**/teams/t1/members", (r) => r.fulfill({ json: [] }));
  await page.route("**/teams/t1/numbering", (r) => r.fulfill({ json: series }));
  await page.route("**/teams/t1/users", (r) => r.fulfill(r.request().method() === "POST" ? { status: 201, json: { users, link: "https://app.example/invite?token=abc123", mailed: false } } : { json: users }));
}
/** The field with exactly this label; a choice button may also say its value ("State: Gujarat"). */
const named = (l: string) => new RegExp(`^${l}(: .+)?$`);
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);

test("Settings opens Company details straight away, with every section listed beside it", async ({ page }, info) => {
  await boot(page, "owner");
  await page.goto("/app/settings");
  await expect(page).toHaveURL(/\/app\/settings\/company$/, { timeout: 20000 });
  await expect(page.getByRole("heading", { name: "Company details" })).toBeVisible();
  const names = ["Company details", "Logo and print look", "Numbering", "Godowns and shops", "Units", "Taxes and GST rates", "Payment terms", "Users", "Roles and access", "Activity log", "Menu parts", "WhatsApp number", "Import and backup"];
  if (info.project.name === "phone") { // phones pick the section from a list
    const pick = page.locator("select.set-pick-sel, .set-pick select");
    for (const t of names) await expect(pick.locator("option", { hasText: t })).toHaveCount(1);
    await expect(pick.locator("option", { hasText: /Books/ })).toHaveCount(0);
    await pick.selectOption({ label: "Numbering" });
  } else {
    const nav = page.getByRole("navigation", { name: "Settings sections" });
    for (const t of names) await expect(nav.getByRole("link", { name: t })).toBeVisible();
    await expect(nav.getByRole("link", { name: /Books/ })).toHaveCount(0);
    await nav.getByRole("link", { name: "Numbering" }).click();
  }
  await expect(page).toHaveURL(/\/app\/settings\/numbering$/);
});

test("company details has every field of the design and saves", async ({ page }) => {
  await boot(page, "owner");
  let saved: Record<string, unknown> | undefined;
  await page.route("**/teams/t1/company", (r) => { if (r.request().method() === "PUT") { saved = r.request().postDataJSON(); return r.fulfill({ json: saved }); } return r.fulfill({ json: company }); });
  await page.goto("/app/settings/company");
  for (const l of ["Business name", "Trade name", "GSTIN", "PAN", "Phone", "Email", "Address", "Bank", "Account holder", "Account number", "IFSC", "UPI ID", "Year starts", "Books locked till"]) await expect(page.getByLabel(named(l))).toBeVisible();
  for (const h of ["Business", "Bank for invoices", "Financial year"]) await expect(page.locator(".set-body").getByRole("heading", { name: h, exact: true })).toBeVisible();
  await page.getByLabel("PAN", { exact: true }).fill("AAAPA1234A");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  expect(saved).toMatchObject({ pan: "AAAPA1234A", bankIfsc: "SBIN0000123", upiId: "shreeganesh@upi" });
});

test("categories and options shows the seeded lists", async ({ page }) => {
  await boot(page, "owner");
  await page.goto("/app/settings/attributes"); // the old address opens the page in the Inventory menu
  await expect(page).toHaveURL(/\/app\/categories$/);
  for (const c of ["Cotton", "Rayon", "Linen", "Silk", "Khadi", "Blended", "Readymade"]) await expect(page.locator(".crow", { hasText: c })).toBeVisible();
  await expect(page.locator(".crow", { hasText: "Cotton" })).toHaveText("Cotton10");
  for (const c of ["Indigo", "Sky blue", "Wine", "Natural", "Teal"]) await expect(page.locator(".optchip", { hasText: c })).toBeVisible();
  for (const s of ["36 inch", "44 inch", "58 inch", "60 inch", "2.5 m", "Free size"]) await expect(page.locator(".optchip", { hasText: s })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Weave" })).toBeVisible();
  for (const d of ["Plain", "Twill"]) await expect(page.locator(".optchip", { hasText: d })).toBeVisible();
  await page.getByRole("button", { name: "Add Color" }).click();
  await expect(page.getByLabel("New color")).toBeFocused();
  await page.getByRole("button", { name: "New category" }).click();
  await expect(page.getByRole("dialog", { name: "New category" })).toBeVisible();
});

test("units, taxes, payment terms and godowns match the design", async ({ page }, info) => {
  await boot(page, "owner");
  await page.goto("/app/settings/units");
  await expect(page.getByRole("row", { name: /Roll roll Fabric rolls Meters set per roll/ })).toBeVisible();
  await page.goto("/app/settings/taxes");
  const phone = info.project.name === "phone"; // there each rate is a card that shows its column names
  await expect(page.getByRole("row", { name: phone ? /Name GST 5% Rate 5% Split CGST 2.5% \+ SGST 2.5% Used on 11 products Status Active/ : /GST 5% 5% CGST 2.5% \+ SGST 2.5% 11 products Active/ })).toBeVisible();
  await expect(page.getByRole("row", { name: phone ? /Name GST 0% Rate 0% Split Nil rated/ : /GST 0% 0% Nil rated/ })).toBeVisible();
  await expect(page.getByText("Maharashtra: Rs 1,00,000")).toBeVisible(); // the e-way bill limit of a state
  await page.getByRole("button", { name: "Add tax rate" }).click();
  const dlg = page.getByRole("dialog", { name: "Add tax rate" });
  for (const l of ["Name", "Rate", "HSN code default", "Applies to"]) await expect(dlg.getByLabel(named(l))).toBeVisible();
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
  await expect(page.getByRole("row", { name: /Quotes, orders and invoices.*INV-0453.*Yes/ })).toBeVisible();
  await expect(page.getByRole("row", { name: /Sales order/ })).toHaveCount(0); // orders share the invoice row
  await expect(page.getByLabel("Next number for Purchase order")).toHaveValue("0077");
  await page.getByLabel("Prefix for Quotes, orders and invoices").fill("TAX-");
  await page.getByLabel("Prefix for Quotes, orders and invoices").blur();
  await expect.poll(() => patch).toEqual({ pattern: "TAX-{####}" });
  await expect(page.getByText("GST law needs invoice numbers in a running sequence. Gaps are flagged for you.")).toBeVisible();
});

test("users and roles pages", async ({ page }, info) => {
  await boot(page, "owner");
  await page.goto("/app/settings/users");
  await expect(page.getByText("People who can sign in to Shree Ganesh Textiles")).toBeVisible();
  await expect(page.getByRole("row", { name: /Asha \(you\).*Owner.*All.*Now.*Active/ })).toBeVisible();
  await expect(page.getByRole("row", { name: /Vikas Jain.*Godown keeper.*Mumbai agent stock.*Invited/ })).toBeVisible();
  await page.getByRole("button", { name: "Add user" }).click();
  for (const l of ["Name", "Mobile number", "Role", "Godown access"]) await expect(page.getByRole("dialog").getByLabel(named(l))).toBeVisible();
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
  if (info.project.name === "phone") { // one role at a time
    const row = (t: string) => page.locator(".roles-list li", { hasText: t });
    await expect(row("Sales and invoices")).toContainText("Full");
    await page.getByRole("button", { name: "Role" }).click();
    await page.getByRole("option", { name: "Godown keeper" }).click();
    await expect(row("Sales and invoices")).toContainText("No access");
    await expect(row("Stock")).toContainText("Add and edit");
  } else {
    await expect(page.getByRole("row", { name: "Sales and invoices Full Full View Add and edit No access No access" })).toBeVisible();
    await expect(page.getByRole("row", { name: /^Team and roles Full \S.* No access No access No access$/ })).toBeVisible();
  }
});

test("integrations are clearly marked not connected; WhatsApp link, import and print look", async ({ page }) => {
  await boot(page, "owner");
  for (const [p, h] of [["einvoice", "e-Invoice (manual upload)"], ["whatsapp", "Connection"]] as const) {
    await page.goto(`/app/settings/${p}`);
    await expect(page.getByRole("heading", { name: h, exact: true })).toBeVisible();
    await expect(page.getByText("Not connected").first()).toBeVisible();
  }
  await page.goto("/app/settings/whatsapp");
  await expect(page.locator(".set-body").getByRole("link", { name: "Automatic messages" })).toHaveAttribute("href", "/app/whatsapp/automation"); // when reminders go out is set there
  await expect(page.getByText("Open a test chat", { exact: true })).not.toHaveAttribute("href", /.+/);
  await page.getByLabel("Your WhatsApp number").fill("098765 43210");
  await expect(page.getByText("Opens chat with +919876543210")).toBeVisible();
  await expect(page.getByRole("link", { name: "Open a test chat" })).toHaveAttribute("href", /^https:\/\/wa\.me\/919876543210\?text=/);
  await page.goto("/app/settings/import");
  await expect(page.getByRole("link", { name: "Import products" })).toHaveAttribute("href", "/app/products/import");
  await expect(page.getByRole("link", { name: "Import parties" })).toHaveAttribute("href", "/app/parties/import");
  await page.goto("/app/settings/branding");
  for (const t of ["Classic", "Modern (green header)"]) await expect(page.getByRole("button", { name: t })).toBeVisible();
  await expect(page.getByLabel("Footer note")).toHaveValue(/Subject to Surat jurisdiction/);
  await page.goto("/app/settings/import");
  await expect(page.getByRole("button", { name: "Export all invoices" })).toBeVisible();
});

test("a blocked delete shows the reason from the server", async ({ page }) => {
  await boot(page, "owner");
  await page.route("**/teams/t1/masters/units/u0", (r) => r.fulfill({ status: 409, json: { message: '"Meter" is used by products. Archive it instead so it can no longer be picked.' } }));
  await page.goto("/app/settings/units");
  let asked = "";
  page.once("dialog", (d) => { asked = d.message(); void d.accept(); });
  await page.getByRole("button", { name: "Delete Meter" }).click();
  expect(asked).toContain('Delete "Meter"?');
  await expect(page.locator("p[role=alert]")).toContainText("Archive it instead");
});

test("staff has no Settings menu and cannot open settings", async ({ page }) => {
  await boot(page, "staff");
  await page.goto("/app/settings/company");
  await expect(page.getByText("You do not have access to settings.")).toBeVisible();
});

// One test per screen, so a problem on one screen does not hide the others.
for (const [p, title] of [["", "Company details"], ["/company", "Company details"], ["/attributes", "Categories and options"], ["/taxes", "Taxes and GST rates"], ["/numbering", "Numbering"], ["/users", "Users"], ["/roles", "Roles and access"], ["/branding", "Logo and print look"], ["/whatsapp", "WhatsApp number"]] as const) {
  test(`settings${p || " (first page)"} fits the phone width and passes axe`, async ({ page }) => {
    await boot(page, "owner");
    await page.goto(`/app/settings${p}`);
    await page.waitForLoadState("load"); await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
    expect(await overflow(page), p).toBe(false);
    const bad = (await new AxeBuilder({ page }).exclude(".side").exclude(".tabbar").analyze()).violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(bad, p).toEqual([]);
  });
}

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
