import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { shot as reportShot } from "./report";

// Sales UI: Invoices, invoice form, invoice view, quotations, orders, credit notes, POS. API mocked; money rules are proven by apps/api/src/sales*.int.test.ts.
const tokenPair = { accessToken: "a", refreshToken: "r", expiresIn: 900 };
const godowns = [{ id: "g1", name: "Surat godown", sort: 0, archived: false }];
const customer = { id: "p1", name: "Mehta Fabrics", kinds: ["customer"], phone: "+91 98765 43210", city: "Mumbai", gstin: "27ABCDE1234F1Z5", archived: false };
const agent = { id: "ag1", name: "Rakesh Bhai", kinds: ["agent"], phone: "9", city: "Surat", gstin: "", archived: false };
const ctx = { id: "p1", name: "Mehta Fabrics", gstin: "27ABCDE1234F1Z5", stateCode: "27", creditDays: 30, creditLimit: 500000, agentId: "ag1", agentName: "Rakesh Bhai", agentCommissionPct: 2, outstanding: 184500, phone: "+91 98765 43210" };
const items = [
  { variantId: "v1", sku: "CP-1042-IND", label: "CP-1042 · 58 inch · Indigo", designNo: "CP-1042", name: "Cotton Poplin Dobby", colour: "Indigo", size: "58 inch", hex: "#3B4A9E", rate: 148, taxPct: 5, stock: 600 },
  { variantId: "v2", sku: "RC-2210-WIN", label: "RC-2210 · 44 inch · Wine", designNo: "RC-2210", name: "Rayon Crepe", colour: "Wine", size: "44 inch", hex: "#8A2E4B", rate: 112, taxPct: 5, stock: 80 },
];
const item = (o: object = {}) => ({ id: "d1", kind: "invoice", book: "gst", number: "INV-0451", status: "confirmed", partyId: "p1", partyName: "Mehta Fabrics", date: "2026-12-07", total: 38760, pairId: null, paid: 0, outstanding: 38760, dueDate: "2027-01-06", validTill: null, qty: 245, agentName: "Rakesh Bhai", fulfil: "to_pack", einv: "pending", note: "", against: null, vendorBillNo: "", ...o });
const full = (o: object = {}) => ({ ...item(), payments: [], subtotal: 43145, tax: 2157.25, cgst: 0, sgst: 0, igst: 2157.25, roundOff: -0.25, total: 45302, placeOfSupply: "27", chPercent: null, parentId: null, cancelReason: "", agentId: "ag1", agentCommissionPct: 2, termsDays: 30, transporterId: null, transporterName: "Shree Roadlines", lrNo: "", irn: "", ackNo: "", ackDate: null, vendorBillDate: null, partyGstin: "27ABCDE1234F1Z5", partyAddress: "Fort", partyCity: "Mumbai", partyPhone: "+91 98765 43210", godownId: "g1",
  lines: [{ id: "l1", variantId: "v1", sku: "CP-1042-IND", label: "x", qty: 120, rate: 148, discPct: 0, taxPct: 5, taxable: 17760, tax: 888, hsn: "5208", designNo: "CP-1042", name: "Cotton Poplin Dobby", colour: "Indigo", size: "58 inch", hex: "#3B4A9E" }], related: [], credited: {}, ...o });
const summary = { billed: 642300, billedCount: 41, unpaid: 334850, unpaidParties: 4, owed: 361200, owedParties: 6, einvPending: 3, paid: 307450, paidCount: 26, dueWeek: 72000, dueWeekCount: 1, inputGst: 21480 };

const company = { legalName: "Shree Ganesh Textiles", gstin: "24ABCDE1234F1Z6", address: "Ring Road", city: "Surat", state: "Gujarat", pincode: "395002", phone: "+91 261 000 0000", email: "", fyStartMonth: 4 };
/** What POST /payments answers when the whole amount went to one document. */
const paidTo = (docId: string, ref: string, amount: number) => ({ id: "pay1", number: "RC-0001", kind: "receipt", partyName: "Mehta Fabrics", amount, allocations: [{ id: "al1", docId, ref, amount }], advanceLeft: 0 });

async function boot(page: Page, ch = false) {
  await page.addInitScript((t) => localStorage.setItem("dhagabook.tokens", JSON.stringify(t)), tokenPair);
  await page.route("**/auth/me", (r) => r.fulfill({ json: { userId: "u", email: "asha@example.com", emailVerified: true, teamId: "t1" } }));
  await page.route("**/teams", (r) => r.fulfill({ json: [{ id: "t1", name: "Asha Textiles", role: "owner", ch, chManager: ch }] }));
  await page.route("**/teams/t1/masters/godowns", (r) => r.fulfill({ json: godowns }));
  await page.route("**/teams/t1/masters/terms", (r) => r.fulfill({ json: [{ id: "t0", name: "Immediate", days: 0 }, { id: "t15", name: "Net 15", days: 15 }, { id: "t30", name: "Net 30", days: 30 }] }));
  await page.route("**/teams/t1/masters/categories", (r) => r.fulfill({ json: [{ id: "c1", name: "Cotton" }, { id: "c2", name: "Rayon" }] }));
  await page.route("**/teams/t1/company", (r) => r.fulfill({ json: company }));
  await page.route("**/teams/t1/print-profile", (r) => r.fulfill({ json: { company, branding: null } })); // what the paper is printed with
  await page.route("**/teams/t1/numbering", (r) => r.fulfill({ json: [{ id: "n1", docType: "invoice", book: "gst", pattern: "INV-{####}", resetFy: false, preview: "INV-0452" }] }));
  await page.route("**/teams/t1/parties?*", (r) => { const k = new URL(r.request().url()).searchParams.get("kind"); return r.fulfill({ json: { items: k === "agent" ? [agent] : k === "transporter" ? [{ ...agent, id: "tr1", name: "Shree Roadlines", kinds: ["transporter"] }] : [customer], nextCursor: null } }); });
  await page.route("**/teams/t1/parties/search*", (r) => r.fulfill({ json: [customer] }));
  await page.route("**/teams/t1/parties/ag1", (r) => r.fulfill({ json: { ...agent, commissionRate: 2 } }));
  await page.route("**/teams/t1/sales/party-context*", (r) => r.fulfill({ json: ctx }));
  await page.route("**/teams/t1/sales/items*", (r) => r.fulfill({ json: items }));
  await page.route("**/teams/t1/sales/summary*", (r) => r.fulfill({ json: summary }));
}
const shot = async (page: Page, n: string) => { if (process.env.SHOTS) await page.screenshot({ path: `/private/tmp/claude-501/s/133161464381/scratchpad/mine/${n}.png`, fullPage: true }); };
const clean = async (page: Page) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
  const axe = await new AxeBuilder({ page }).analyze();
  expect(axe.violations.filter((v) => v.impact === "critical" || v.impact === "serious")).toEqual([]);
};

test("bills list: tiles, tabs, design columns, row menu, filters sent to the API", async ({ page }, info) => {
  await boot(page);
  const seen: URLSearchParams[] = [];
  await page.route("**/teams/t1/sales/docs?*", (r) => { seen.push(new URL(r.request().url()).searchParams); return r.fulfill({ json: { items: [item(), item({ id: "d2", number: "INV-0450", partyName: "Rajesh Garments", total: 28640, paid: 28640, outstanding: 0, einv: "done" }), item({ id: "d3", number: "INV-0449", total: 3250, paid: 3250, outstanding: 0, einv: "not_needed" })], nextCursor: null } }); });
  await page.route("**/teams/t1/sales/drafts*", (r) => r.fulfill({ json: { items: [item({ id: "dr1", number: "Draft", status: "draft" })], nextCursor: null } }));
  await page.goto("/app/invoices");
  await expect(page.getByRole("heading", { name: "Bills", exact: true })).toBeVisible();
  await expect(page.getByText("Tax invoices for business and retail customers")).toBeVisible();
  for (const t of ["Billed this month", "To receive", "e-Invoice pending", "Fully paid this month"]) await expect(page.getByText(t, { exact: true }).first()).toBeVisible();
  await expect(page.getByText("₹6,42,300")).toBeVisible();
  await expect(page.getByText("₹3,61,200")).toBeVisible(); // everything owed, old bills included
  for (const h of ["Bill", "Date", "Customer", "Amount", "Payment", "e-Invoice"]) await expect(page.getByRole("columnheader", { name: h, exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "INV-0451" })).toBeVisible();
  await expect(page.getByText("₹38,760", { exact: true })).toBeVisible();
  await expect(page.getByText("IRN done")).toBeVisible();
  await expect(page.getByText("Not needed", { exact: true })).toBeVisible();
  await shot(page, "Bills");
  await page.getByRole("button", { name: "Row actions" }).first().click();
  for (const m of ["View bill", "Duplicate", "Print", "Create e-invoice", "Create e-way bill", "Make sale return", "Cancel bill"]) await expect(page.getByRole("menuitem", { name: m })).toBeVisible();
  await shot(page, "Bills-RowMenu");
  // Cancelling an invoice that has a receipt offers to undo the whole sale with one reason.
  await page.route("**/teams/t1/sales/docs/*/delete-check", (r) => r.fulfill({ json: { blockers: [{ text: "Receipt RC-0007 was recorded against this. Go there and cancel it first.", href: "/app/payments/pay7" }] } }));
  await page.route("**/teams/t1/sales/docs/*/undo-check", (r) => r.fulfill({ json: { items: [{ label: "Receipt", number: "RC-0007", href: "/app/payments/pay7" }, { label: "Bill", number: "INV-1", href: "/app/invoices/i1" }, { label: "Order", number: "SO-1", href: "/app/sales-orders/o1" }] } }));
  let undone = "";
  await page.route("**/teams/t1/sales/docs/*/undo", (r) => { undone = r.request().postData() ?? ""; return r.fulfill({ json: { items: [] } }); });
  await page.getByRole("menuitem", { name: "Cancel bill" }).click();
  const del = page.getByRole("dialog", { name: "Cancel bill and everything linked INV-0451" });
  await expect(del.getByText("This also cancels 2 other documents from the same sale")).toBeVisible();
  await expect(del.getByText(/Receipt RC-0007/)).toBeVisible();
  await expect(del.getByRole("link", { name: "Open" }).first()).toHaveAttribute("href", "/app/payments/pay7");
  await expect(del.getByRole("button", { name: "Cancel bill and everything linked" })).toBeDisabled();
  await reportShot(page, info, "undo this sale");
  await del.getByLabel("Reason").fill("Wrong customer");
  await del.getByRole("button", { name: "Cancel bill and everything linked" }).click();
  await expect.poll(() => undone).toContain("Wrong customer");
  seen.length = 0;
  await page.getByRole("tab", { name: "Unpaid" }).click();
  await expect.poll(() => seen.at(-1)?.get("pay")).toBe("unpaid");
  await page.getByRole("tab", { name: "Draft" }).click();
  await expect(page.getByRole("link", { name: "Draft" }).first()).toBeVisible();
  await clean(page);
});

/** On a phone the agent, terms and place of supply sit behind "More details". */
async function openMore(page: import("@playwright/test").Page) {
  const b = page.getByRole("button", { name: /^More details/ });
  await page.getByLabel("Customer", { exact: true }).waitFor(); // the form has rendered
  if (await b.isVisible()) await b.click();
}

/** A page action: a button on a computer, inside the More menu on a phone. */
async function pageAction(page: Page, label: string) {
  const more = page.locator(".ph").getByRole("button", { name: "More actions" });
  const b = page.locator(".ph").getByRole("button", { name: label, exact: true });
  await expect(b.or(more).filter({ visible: true }).first()).toBeVisible(); // the page head has rendered
  if (await b.isVisible()) return b.click();
  await more.click();
  await page.getByRole("menuitem", { name: label, exact: true }).click();
}

test("a new estimate has both Valid till and Payment terms, and the customer's terms fill in", async ({ page }) => {
  await boot(page);
  await page.goto("/app/quotations/new");
  await openMore(page);
  await expect(page.getByLabel("Valid till")).toBeVisible();
  await expect(page.getByLabel("Payment terms")).toBeVisible();
  await page.getByLabel("Customer", { exact: true }).click();
  await page.getByRole("option", { name: /Mehta Fabrics/ }).click();
  await expect(page.getByLabel("Payment terms")).toHaveText("Net 30");
});

test("bill form: design fields, totals with IGST, customer account, confirm sends every new field once", async ({ page }) => {
  await boot(page);
  let body: Record<string, unknown> | null = null; let key = "";
  await page.route("**/teams/t1/sales/invoices", (r) => { body = r.request().postDataJSON(); key = r.request().headers()["idempotency-key"] ?? ""; return r.fulfill({ status: 201, json: full() }); });
  await page.route("**/teams/t1/sales/docs/d1", (r) => r.fulfill({ json: full() }));
  await page.goto("/app/invoices/new");
  await expect(page.getByRole("heading", { name: "New bill" })).toBeVisible();
  await openMore(page);
  await page.getByLabel("Customer", { exact: true }).click();
  await page.getByRole("option", { name: /Mehta Fabrics/ }).click();
  await expect(page.getByText("Business customer · GSTIN checked")).toBeVisible();
  await expect(page.getByLabel("Bill no")).toHaveValue("INV-0452");
  await expect(page.getByText("Set when you confirm")).toBeVisible();
  await expect(page.getByText("Gets 2% when payment comes")).toBeVisible();
  await expect(page.getByText("Other state, so IGST applies")).toBeVisible();
  await expect(page.getByLabel("Payment terms")).toHaveText("Net 30");
  await page.getByLabel("Add item").click();
  await page.getByRole("option", { name: /Cotton Poplin Dobby/ }).click();
  await page.getByRole("option", { name: /Rayon Crepe/ }).click();
  await page.keyboard.press("Escape");
  await page.getByLabel("Quantity of Cotton Poplin Dobby Indigo").fill("120");
  await page.getByLabel("Quantity of Rayon Crepe Wine").fill("80");
  await page.getByLabel("Discount % of Rayon Crepe Wine").fill("10");
  // 120 x 148 = 17,760; 80 x 112 less 10% = 8,064; taxable 25,824; IGST 5% = 1,291.20
  await expect(page.getByText("Taxable value (200)")).toBeVisible();
  await expect(page.getByText("₹25,824.00")).toBeVisible();
  await expect(page.getByText("IGST at 5%")).toBeVisible();
  await expect(page.getByText("₹1,291.20")).toBeVisible();
  await expect(page.getByTestId("total")).toHaveText("₹27,115.00");
  await expect(page.getByText("Owes you now")).toBeVisible();
  await expect(page.getByText("₹1,84,500", { exact: true })).toBeVisible();
  await expect(page.getByText("₹2,11,615", { exact: true })).toBeVisible();
  await expect(page.getByText("₹5,00,000", { exact: true })).toBeVisible();
  await expect(page.getByText("Agent commission")).toBeVisible();
  await page.getByLabel("Notes for the customer").fill("Thank you for your order.");
  await page.getByLabel("LR number").fill("LR-77");
  await page.getByLabel("LR number").blur(); // on a phone the Confirm bar steps aside while a field is being typed in
  await shot(page, "InvoiceNew");
  await page.getByRole("button", { name: "Confirm bill" }).first().click();
  await expect(page.getByRole("dialog", { name: "Confirm bill" })).toBeVisible();
  await expect(page.getByText("200 across 2 products")).toBeVisible();
  await shot(page, "InvoiceNew-Confirm");
  await page.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(page).toHaveURL(/\/app\/invoices\/d1/);
  expect(key).toBeTruthy();
  expect(body).toMatchObject({ partyId: "p1", godownId: "g1", agentId: "ag1", termsDays: 30, placeOfSupply: "27", lrNo: "LR-77", note: "Thank you for your order.", book: "gst", chPercent: 0 });
  expect((body as unknown as { lines: object[] }).lines).toEqual([{ variantId: "v1", qty: 120, rate: 148, taxPct: 5, discPct: 0, cessPct: 0 }, { variantId: "v2", qty: 80, rate: 112, taxPct: 5, discPct: 10, cessPct: 0 }]);
});

test("bill form: a filled form has no accessibility problems and does not scroll sideways", async ({ page }) => {
  await boot(page);
  await page.goto("/app/invoices/new");
  await openMore(page);
  await page.getByLabel("Customer", { exact: true }).click();
  await page.getByRole("option", { name: /Mehta Fabrics/ }).click();
  await page.getByLabel("Add item").click();
  await page.getByRole("option", { name: /Cotton Poplin Dobby/ }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByText("Owes you now")).toBeVisible();
  await clean(page);
});

test("on a phone the Confirm button stays at the bottom of the screen", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "sticky bar is for phones");
  await boot(page);
  await page.goto("/app/invoices/new");
  const bar = page.locator(".sl-confirm");
  await expect(bar).toBeVisible();
  expect(await bar.evaluate((e) => getComputedStyle(e).position)).toBe("fixed");
});

test("a failed confirm keeps the form and the retry sends the same Idempotency-Key", async ({ page }) => {
  await boot(page);
  const keys: string[] = []; let n = 0;
  await page.route("**/teams/t1/sales/invoices", (r) => { keys.push(r.request().headers()["idempotency-key"] ?? ""); n++; return n === 1 ? r.abort() : r.fulfill({ status: 201, json: full() }); });
  await page.route("**/teams/t1/sales/docs/d1", (r) => r.fulfill({ json: full() }));
  await page.goto("/app/invoices/new");
  await page.getByLabel("Customer", { exact: true }).click();
  await page.getByRole("option", { name: /Mehta Fabrics/ }).click();
  await page.getByLabel("Add item").click();
  await page.getByRole("option", { name: /Cotton Poplin Dobby/ }).click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Confirm bill" }).first().click();
  await page.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(page.locator("p[role=alert]")).toContainText(/will not make a second document/);
  await expect(page.getByLabel("Quantity of Cotton Poplin Dobby Indigo")).toBeVisible();
  await page.getByRole("button", { name: "Confirm bill" }).first().click();
  await page.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(page).toHaveURL(/\/app\/invoices\/d1/);
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBeTruthy();
  expect(keys[0]).toBe(keys[1]);
});

test("save draft sends the draft route, no stock call; CH split is available only with the CH right", async ({ page }) => {
  await boot(page, true);
  let draft: Record<string, unknown> | null = null;
  await page.route("**/teams/t1/sales/drafts", (r) => { draft = r.request().postDataJSON(); return r.fulfill({ status: 201, json: { id: "dr1" } }); });
  await page.route("**/teams/t1/sales/drafts?*", (r) => r.fulfill({ json: { items: [], nextCursor: null } }));
  await page.route("**/teams/t1/sales/docs?*", (r) => r.fulfill({ json: { items: [], nextCursor: null } }));
  await page.goto("/app/invoices/new");
  await page.getByLabel("Customer", { exact: true }).click();
  await page.getByRole("option", { name: /Mehta Fabrics/ }).click();
  await page.getByLabel("Add item").click();
  await page.getByRole("option", { name: /Cotton Poplin Dobby/ }).click();
  await page.keyboard.press("Escape");
  await page.getByLabel("CH share %").fill("40");
  await expect(page.getByTestId("ch-total")).toBeVisible();
  await pageAction(page, "Save draft");
  await expect(page).toHaveURL(/\/app\/invoices$/);
  expect(draft).toMatchObject({ partyId: "p1", chPercent: 40, kind: "invoice" });
});

test("leaving a half-made bill keeps it as a draft, and the list points to it", async ({ page }) => {
  await boot(page);
  const drafts: Record<string, unknown>[] = [];
  await page.route("**/teams/t1/sales/drafts", (r) => { drafts.push(r.request().postDataJSON()); return r.fulfill({ status: 201, json: { id: "dr1" } }); });
  await page.route("**/teams/t1/sales/drafts?*", (r) => r.fulfill({ json: { items: drafts.length ? [item({ id: "dr1", number: "Draft", status: "draft" })] : [], nextCursor: null } }));
  await page.route("**/teams/t1/sales/docs?*", (r) => r.fulfill({ json: { items: [], nextCursor: null } }));
  await page.goto("/app/invoices/new");
  await page.getByLabel("Customer", { exact: true }).click();
  await page.getByRole("option", { name: /Mehta Fabrics/ }).click();
  await page.getByLabel("Add item").click();
  await page.getByRole("option", { name: /Cotton Poplin Dobby/ }).click();
  await page.keyboard.press("Escape");
  await page.getByRole("link", { name: "Bills", exact: true }).locator("visible=true").first().click();
  await expect(page).toHaveURL(/\/app\/invoices$/);
  await expect.poll(() => drafts.length).toBe(1);
  expect(drafts[0]).toMatchObject({ partyId: "p1", kind: "invoice" });
  await page.getByRole("button", { name: "Open drafts" }).click();
  await expect(page.getByRole("link", { name: "Draft" }).first()).toBeVisible();
});

test("confirming an opened draft saves what is on the screen first, with its charges", async ({ page }) => {
  await boot(page);
  const calls: string[] = []; let put: Record<string, unknown> = {};
  await page.route("**/teams/t1/sales/drafts/dr1", (r) => { if (r.request().method() === "PUT") { calls.push("save"); put = r.request().postDataJSON(); } return r.fulfill({ json: { id: "dr1", kind: "invoice", partyId: "p1", partyName: "Mehta Fabrics", date: "2026-12-01", note: "", book: "gst", chPercent: 0, godownId: "g1", vendorBillNo: "", lrNo: "", lines: [{ variantId: "v1", qty: 2, rate: 100, taxPct: 5, discPct: 0 }], charges: [{ label: "Freight", sac: "9965", amount: 250, taxPct: 18 }], tcsPct: 1, total: 0, updatedAt: "" } }); });
  await page.route("**/teams/t1/sales/drafts/dr1/confirm", (r) => { calls.push("confirm"); return r.fulfill({ status: 201, json: full() }); });
  await page.route("**/teams/t1/sales/docs/d1", (r) => r.fulfill({ json: full() }));
  await page.goto("/app/invoices/new?draft=dr1");
  await page.getByLabel(/^Quantity of /).first().fill("7");
  await page.keyboard.press("Tab"); await page.evaluate(() => (document.activeElement as HTMLElement).blur()); // on a phone the Confirm bar hides while typing
  await page.getByRole("button", { name: "Confirm bill" }).first().click();
  await page.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect.poll(() => calls).toEqual(["save", "confirm"]);
  expect(put).toMatchObject({ tcsPct: 1, charges: [{ label: "Freight", amount: 250 }], lines: [{ variantId: "v1", qty: 7 }] });
});

test("bill view: paper, status, next steps and the share dialog", async ({ page }) => {
  await boot(page);
  await page.route("**/teams/t1/sales/docs/d1", (r) => r.fulfill({ json: full() }));
  await page.goto("/app/invoices/d1");
  await expect(page.getByRole("heading", { name: "INV-0451" })).toBeVisible();
  await expect(page.getByText("TAX INVOICE")).toBeVisible();
  await expect(page.getByText("Shree Ganesh Textiles").first()).toBeVisible();
  await expect(page.getByText("Place of supply: Maharashtra")).toBeVisible();
  // The agent is on the page for the team, not on the customer's paper.
  await expect(page.getByRole("link", { name: "Rakesh Bhai" })).toHaveAttribute("href", "/app/agents/ag1");
  await expect(page.locator(".sl-inv").getByText("Rakesh Bhai")).toHaveCount(0);
  await expect(page.getByText("IGST 5%")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Status" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Receive payment" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Create e-way bill" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Make sale return" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Send reminder on WhatsApp" })).toHaveCount(0);
  await shot(page, "InvoiceView");
  await page.getByRole("button", { name: "Share" }).click();
  await expect(page.getByRole("dialog", { name: "Share INV-0451" })).toBeVisible();
  for (const b of ["WhatsApp", "Email", "Download PDF", "Open WhatsApp"]) await expect(page.getByRole("dialog", { name: "Share INV-0451" }).getByRole("button", { name: b, exact: true })).toBeVisible();
  await expect(page.getByLabel("Message")).toHaveValue(/INV-0451/);
  await shot(page, "InvoiceView-Share");
});

test("estimates, orders and sale returns lists have the design columns and tabs", async ({ page }) => {
  await boot(page);
  const q = item({ id: "q1", kind: "quotation", number: "QT-0128", status: "draft", validTill: "2099-12-14", total: 72400, partyName: "Rajesh Garments" });
  await page.route("**/teams/t1/sales/docs?*", (r) => { const k = new URL(r.request().url()).searchParams.get("kind"); return r.fulfill({ json: { items: [k === "quotation" ? q : k === "order" ? item({ id: "o1", kind: "order", number: "SO-0211", status: "confirmed", total: 72400, qty: 480 }) : item({ id: "c1", kind: "credit_note", number: "CN-0014", against: "INV-0431", note: "Colour fade, 12 m returned", total: 1860 })], nextCursor: null } }); });
  await page.goto("/app/quotations");
  await expect(page.getByRole("heading", { name: "Estimates" })).toBeVisible();
  for (const t of ["All", "Open", "Won", "Expired"]) await expect(page.getByRole("tab", { name: t, exact: true })).toBeVisible();
  for (const h of ["Estimate", "Date", "Customer", "Valid till", "Amount", "Status"]) await expect(page.getByRole("columnheader", { name: h, exact: true })).toBeVisible();
  await expect(page.getByText("Open", { exact: true }).nth(1)).toBeVisible();
  await shot(page, "Estimates");
  await page.goto("/app/sales-orders");
  for (const t of ["All", "To pack", "Ready to ship", "Delivered"]) await expect(page.getByRole("tab", { name: t, exact: true })).toBeVisible();
  for (const h of ["Order", "Agent", "Qty", "Status"]) await expect(page.getByRole("columnheader", { name: h, exact: true })).toBeVisible();
  await expect(page.locator("tbody").getByText("To pack", { exact: true })).toBeVisible();
  await shot(page, "SalesOrders");
  await page.goto("/app/credit-notes");
  for (const h of ["Sale return", "Against", "Reason", "Amount"]) await expect(page.getByRole("columnheader", { name: h, exact: true })).toBeVisible();
  await expect(page.getByText("Colour fade, 12 m returned")).toBeVisible();
  await expect(page.getByText("₹1,860")).toBeVisible();
  await shot(page, "CreditNotes");
  await clean(page);
});

test("point of sale: tap products, GST is added on top of the price, pay and print the receipt", async ({ page }) => {
  await boot(page);
  let inv: { lines: { qty: number; rate: number }[] } | null = null;
  await page.route("**/teams/t1/parties/search*", (r) => r.fulfill({ json: [{ ...customer, id: "w1", name: "Cash sale", gstin: "" }] }));
  await page.route("**/teams/t1/accounts", (r) => r.fulfill({ json: [{ id: "a1", name: "Cash", kind: "cash", book: "gst", openingAmount: 0, openingDate: "2026-04-01", archived: false }] }));
  await page.route("**/teams/t1/sales/invoices", (r) => { inv = r.request().postDataJSON(); return r.fulfill({ status: 201, json: full({ total: 1050, number: "INV-0453" }) }); });
  await page.route("**/teams/t1/payments", (r) => r.fulfill({ status: 201, json: { id: "pay1" } }));
  await page.route("**/teams/t1/sales/docs/d1", (r) => r.fulfill({ json: full() }));
  await page.route("**/teams/t1/sales/items*", (r) => r.fulfill({ json: items.map((i) => ({ ...i, unit: "m" })) }));
  await page.goto("/app/pos");
  await expect(page.getByRole("heading", { name: "Point of sale" })).toBeVisible();
  await expect(page.getByText("₹148 per m")).toBeVisible();
  await page.getByRole("button", { name: "Add Cotton Poplin Dobby Indigo" }).click();
  await page.getByLabel("Quantity of Cotton Poplin Dobby Indigo").fill("10");
  await expect(page.getByTestId("total")).toHaveText("₹1,554"); // 10 x 148 = 1,480 and 5% GST on top, as on an invoice
  await expect(page.getByText("₹1,480.00").first()).toBeVisible();
  await expect(page.getByText("GST 5% added on top")).toBeVisible();
  await expect(page.getByText("₹74.00")).toBeVisible();
  await shot(page, "POS");
  await page.getByRole("button", { name: "UPI" }).click();
  await page.getByRole("button", { name: "Take payment ₹1,554 and print" }).click();
  await expect(page).toHaveURL(/\/app\/invoices\/d1\/print/);
  expect(inv!.lines[0]).toMatchObject({ qty: 10, rate: 148, taxPct: 5 });
});

test("point of sale: a design with options is one card, and its colours are picked and added together", async ({ page }) => {
  await boot(page);
  const v = (id: string, colour: string, size: string, o: object = {}) => ({ variantId: id, sku: id, label: `${colour} ${size}`, designNo: "AK-1", name: "Anarkali", colour, size, hex: "#B03060", rate: 500, taxPct: 5, stock: 12, thumbUrl: null, colourImage: false, unit: "m", ...o });
  await page.route("**/teams/t1/sales/items*", (r) => r.fulfill({ json: [v("a1", "Red", "S"), v("a2", "Red", "M"), v("a3", "Blue", "S", { rate: 600 }), { ...v("k1", "Cream", "Free"), designNo: "KT-2", name: "Cotton Kurti" }] }));
  await page.route("**/teams/t1/parties/search*", (r) => r.fulfill({ json: [{ ...customer, id: "w1", name: "Cash sale", gstin: "" }] }));
  await page.route("**/teams/t1/accounts", (r) => r.fulfill({ json: [] }));
  await page.goto("/app/pos");
  // 3 Anarkali options + 1 Kurti = 2 cards, not 4.
  await expect(page.getByRole("button", { name: /Choose options for Anarkali/ })).toBeVisible();
  await expect(page.getByText("3 options")).toBeVisible();
  await expect(page.getByText("₹500 to ₹600 per m")).toBeVisible();
  await expect(page.locator(".sl-pos .tile")).toHaveCount(2);
  await page.getByRole("button", { name: /Choose options for Anarkali/ }).click();
  const dlg = page.getByRole("dialog", { name: "Anarkali" });
  await expect(dlg.getByRole("listitem")).toHaveCount(3);
  await expect(dlg.getByRole("button", { name: /Add .* to bill/ })).toBeDisabled();
  await shot(page, "POS-Options");
  await dlg.getByLabel("Quantity of Red S").fill("3");
  await dlg.getByRole("button", { name: "More Blue S" }).click();
  await dlg.getByRole("button", { name: "More Blue S" }).click();
  await dlg.getByRole("button", { name: "Add 2 options to bill" }).click();
  await expect(dlg).toBeHidden();
  await expect(page.getByLabel("Quantity of Anarkali Red")).toHaveValue("3");
  await expect(page.getByLabel("Quantity of Anarkali Blue")).toHaveValue("2");
  // A design with a single option is added straight away.
  await page.getByRole("button", { name: "Add Cotton Kurti Cream" }).click();
  await expect(page.getByLabel("Quantity of Cotton Kurti Cream")).toHaveValue("1");
  // Opening the picker again shows what is already on the bill.
  await page.getByLabel("Discount % of Anarkali Red").fill("5");
  await page.getByRole("button", { name: "Choose options", exact: true }).click();
  await expect(dlg.getByLabel("Quantity of Red S")).toHaveValue("3");
  // Changing the quantity there keeps the discount given on the bill.
  await dlg.getByLabel("Quantity of Red S").fill("4");
  await dlg.getByRole("button", { name: "Add 2 options to bill" }).click();
  await expect(page.getByLabel("Quantity of Anarkali Red")).toHaveValue("4");
  await expect(page.getByLabel("Discount % of Anarkali Red")).toHaveValue("5");
});

test("order page: bill and deliver in one click, then receive payment, without leaving the page", async ({ page }) => {
  await boot(page);
  let invoiced = false; let convertBody: unknown; let payBody: Record<string, unknown> | undefined;
  const order = () => full({ id: "o1", kind: "order", number: "SO-0007", status: invoiced ? "invoiced" : "confirmed", fulfil: invoiced ? "delivered" : "to_pack", related: invoiced ? [{ id: "d1", kind: "invoice", book: "gst", number: "INV-0451", status: "confirmed", total: 45302 }] : [] });
  await page.route("**/teams/t1/sales/docs/o1", (r) => r.fulfill({ json: order() }));
  await page.route("**/teams/t1/sales/docs/d1", (r) => r.fulfill({ json: full({ outstanding: 45302, paid: 0 }) }));
  await page.route("**/teams/t1/sales/docs/o1/convert", (r) => { convertBody = r.request().postDataJSON(); invoiced = true; return r.fulfill({ status: 201, json: full() }); });
  await page.route("**/teams/t1/accounts", (r) => r.fulfill({ json: [{ id: "a1", name: "Cash in hand", kind: "cash", book: "gst", openingAmount: 0, openingDate: "2026-04-01", archived: false }] }));
  await page.route("**/teams/t1/payments", (r) => { payBody = r.request().postDataJSON(); return r.fulfill({ status: 201, json: paidTo("d1", "INV-0451", 45302) }); });
  await page.goto("/app/sales-orders/o1");
  await page.getByRole("button", { name: /Bill and deliver/ }).click();
  await expect(page).toHaveURL(/\/app\/sales-orders\/o1$/);
  expect(convertBody).toMatchObject({ godownId: "g1" });
  await expect(page.getByText("INV-0451, ₹45,302")).toBeVisible();
  await page.getByRole("button", { name: /Receive payment/ }).click();
  await page.getByRole("button", { name: /^Receive ₹/ }).click();
  await expect.poll(() => payBody).toMatchObject({ kind: "receipt", partyId: "p1", accountId: "a1", amount: 45302 });
});

test("estimate to order and bill: when stock is short the order is made and the reason is shown", async ({ page }) => {
  await boot(page);
  await page.route("**/teams/t1/sales/docs/q1", (r) => r.fulfill({ json: full({ id: "q1", kind: "quotation", number: "QT-0003", status: "draft" }) }));
  await page.route("**/teams/t1/sales/docs/o9", (r) => r.fulfill({ json: full({ id: "o9", kind: "order", number: "SO-0009", status: "confirmed", fulfil: "to_pack" }) }));
  await page.route("**/teams/t1/sales/docs/q1/convert", (r) => r.fulfill({ status: 201, json: full({ id: "o9", kind: "order", number: "SO-0009", status: "confirmed" }) }));
  await page.route("**/teams/t1/sales/docs/o9/convert", (r) => r.fulfill({ status: 409, json: { message: "Only 9 in stock of Denim, Black 40" } }));
  await page.goto("/app/quotations/q1");
  await page.getByRole("button", { name: /Convert to order and bill/ }).click();
  await expect(page).toHaveURL(/\/app\/sales-orders\/o9/);
  await expect(page.getByText(/The order is made, but the bill could not be: Only 9 in stock/)).toBeVisible();
});

test("bill page: Create e-way bill opens its form; once made the bill shows its number, valid upto and Open e-way bill", async ({ page }) => {
  await boot(page);
  let body: Record<string, unknown> | undefined;
  const made = { id: "e1", billNo: "", docId: "d1", invoice: "INV-0451", party: "Shah Textile Traders", vehicleNo: "", validTill: null as string | null, status: "draft", transporter: "", mode: "road", distanceKm: 0, fromPlace: "", toPlace: "", total: 38760, madeOn: "2026-12-07" };
  let rows: unknown[] = [];
  await page.route("**/teams/t1/sales/docs/d1", (r) => r.fulfill({ json: full() }));
  await page.route("**/teams/t1/e-way-bills", (r) => { if (r.request().method() === "POST") { body = r.request().postDataJSON(); rows = [made]; return r.fulfill({ status: 201, json: { id: "e1", existed: false } }); } return r.fulfill({ json: { rows, active: 0, endingToday: 0, madeThisMonth: 0 } }); });
  await page.goto("/app/invoices/d1");
  await page.getByRole("button", { name: "Create e-way bill" }).click();
  await expect.poll(() => body).toEqual({ docId: "d1" });
  await expect(page).toHaveURL(/\/app\/e-way-bill\/e1$/);
  // one e-way bill per invoice: the invoice now shows the bill instead of the button
  Object.assign(made, { status: "active", billNo: "291005551234", validTill: "2026-12-20T18:29:59Z" });
  await page.goto("/app/invoices/d1");
  await expect(page.getByRole("button", { name: "Create e-way bill" })).toHaveCount(0);
  await expect(page.getByText("e-Way bill: 291005551234 · valid upto 20/12/2026").first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Open e-way bill" })).toHaveAttribute("href", "/app/e-way-bill/e1");
});

test("new bill: choose products, press Add, then plus and minus set the metres", async ({ page }) => {
  await boot(page);
  await page.goto("/app/invoices/new");
  await page.getByLabel("Customer", { exact: true }).click();
  await page.getByRole("option", { name: /Mehta Fabrics/ }).click();
  await page.getByRole("button", { name: "Choose products" }).click();
  await page.getByRole("button", { name: "Cotton Poplin Dobby, choose colour and size" }).click();
  await page.getByRole("button", { name: "Add Cotton Poplin Dobby Indigo 58 inch" }).click();
  await page.getByRole("button", { name: "More Cotton Poplin Dobby Indigo 58 inch" }).click();
  await expect(page.getByLabel("Quantity of Cotton Poplin Dobby Indigo 58 inch")).toHaveValue("2");
  await page.getByRole("dialog", { name: /Cotton Poplin Dobby, Indigo and size/ }).getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await expect(page.getByLabel("Quantity of Cotton Poplin Dobby Indigo")).toHaveValue("2");
});

test("choose products: one card per design, a colour opens a window to pick the size, with suggestions", async ({ page }) => {
  await boot(page);
  const v = (id: string, colour: string, size: string) => ({ variantId: id, sku: id, label: `K ${colour} ${size}`, designNo: "AK-1", name: "Anarkali Kurti", colour, size, hex: "#c33", rate: 500, taxPct: 5, stock: 20 });
  await page.route("**/teams/t1/sales/items*", (r) => r.fulfill({ json: [v("a1", "Red", "S"), v("a2", "Red", "M"), v("a3", "Blue", "S"), v("a4", "Blue", "M")] }));
  await page.goto("/app/invoices/new");
  await page.getByLabel("Customer", { exact: true }).click();
  await page.getByRole("option", { name: /Mehta Fabrics/ }).click();
  await page.getByRole("button", { name: "Choose products" }).click();
  await expect(page.getByRole("button", { name: "Anarkali Kurti, choose colour and size" })).toHaveCount(1);
  await page.getByRole("button", { name: "Anarkali Kurti, choose colour and size" }).click();
  await page.getByRole("button", { name: "Add Anarkali Kurti Red S" }).click();
  await page.getByRole("button", { name: "More Anarkali Kurti Red S" }).click();
  await expect(page.getByLabel("Quantity of Anarkali Kurti Red S")).toHaveValue("2");
  await page.getByRole("button", { name: "+ S in all other colours" }).click();
  await page.getByRole("dialog", { name: /Anarkali Kurti, Red and size/ }).getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("button", { name: "Anarkali Kurti, choose colour and size" })).toContainText("2 added");
});

test("add from bundle: type how many bundles and every size gets its quantity", async ({ page }) => {
  await boot(page);
  await page.route("**/teams/t1/bundles", (r) => r.fulfill({ json: [{ id: "b1", productId: "pr1", designNo: "CP-1042", colourId: null, name: "Indigo set", archived: false, items: [{ productId: "pr1", piece: "Mixed", price: 0, colourId: null, colour: "", sizeId: "s1", size: "58 inch", qty: 2 }, { productId: "pr1", piece: "Mixed", price: 0, colourId: null, colour: "", sizeId: "s2", size: "44 inch", qty: 3 }], onHand: [] }] }));
  await page.route("**/teams/t1/products/pr1", (r) => r.fulfill({ json: { id: "pr1", designNo: "CP-1042", name: "Mixed", variants: [{ id: "v1", sizeId: "s1", colourId: null, archived: false }, { id: "v2", sizeId: "s2", colourId: null, archived: false }] } }));
  await page.goto("/app/invoices/new");
  await page.getByLabel("Customer", { exact: true }).click();
  await page.getByRole("option", { name: /Mehta Fabrics/ }).click();
  await page.getByRole("button", { name: "Add from bundle" }).click();
  // Nothing is chosen until a number is given.
  await expect(page.getByLabel("Number of Indigo set bundles")).toHaveValue("");
  await expect(page.getByRole("button", { name: "Add bundles", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "More Indigo set" }).click();
  await expect(page.getByRole("button", { name: "Add 1 bundle (5)" })).toBeEnabled();
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/bundle-${test.info().project.name}.png` });
  await page.getByLabel("Number of Indigo set bundles").fill("3");
  await page.getByRole("button", { name: /^Add 3 bundles/ }).click();
  // One row for the bundle, no row per size.
  const count = page.getByLabel("Bundles of Indigo set");
  await expect(count).toHaveValue("3");
  await expect(page.getByText("Bundle of 5 · 15")).toBeVisible();
  await expect(page.getByLabel(/^Quantity of /)).toHaveCount(0);
  if (process.env.SHOT_DIR) await page.locator(".sl-items").screenshot({ path: `${process.env.SHOT_DIR}/bundle-row-${test.info().project.name}.png` });
  // Two fewer bundles take their sizes along; what is sent holds the sizes and the bundle.
  await count.fill("2");
  await page.getByLabel("Price of Indigo set").fill("100");
  await expect(page.getByTestId("totals")).toContainText("₹1,000.00");
  await page.getByRole("button", { name: "Add from bundle" }).click();
  await page.getByRole("button", { name: "More Indigo set" }).click();
  await page.getByRole("button", { name: "Add 1 bundle (5)" }).click();
  await expect(count).toHaveValue("3");
  await page.getByRole("button", { name: "Remove Indigo set" }).click();
  await expect(page.getByText(/^No items yet/)).toBeVisible();
});

test("a saved document and its print show the bundle as one row", async ({ page }) => {
  await boot(page);
  const d = full(), l = d.lines[0]!;
  const lines = ["S", "M"].map((size, i) => ({ ...l, id: `l${i}`, variantId: `v${i}`, size, qty: 4, rate: 100, discPct: 0, taxable: 400 }));
  await page.route("**/teams/t1/sales/docs/d1", (r) => r.fulfill({ json: { ...d, lines, bundles: [{ id: "b1", name: "Set 111", count: 2, items: [{ variantId: "v0", qty: 2 }, { variantId: "v1", qty: 2 }] }] } }));
  await page.goto("/app/invoices/d1/print");
  const rows = page.locator(".sl-inv .tb").first().locator("tbody tr");
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("Set 111, 2 bundles");
  await expect(rows).toContainText("800.00");
});

test("choose products: a size with no stock can get stock right there", async ({ page }) => {
  await boot(page);
  let sent: Record<string, unknown> = {};
  await page.route("**/teams/t1/sales/items*", (r) => r.fulfill({ json: [{ variantId: "z1", sku: "z1", label: "K Silver S", designNo: "AK-1", name: "Anarkali Kurti", colour: "Silver", size: "S", hex: null, rate: 500, taxPct: 5, stock: 0 }] }));
  await page.route("**/teams/t1/masters/godowns", (r) => r.fulfill({ json: [{ id: "g1", name: "Surat godown", archived: false }] }));
  await page.route("**/teams/t1/stock/adjust", (r) => { sent = r.request().postDataJSON(); return r.fulfill({ status: 201, json: {} }); });
  await page.goto("/app/invoices/new");
  await page.getByLabel("Customer", { exact: true }).click();
  await page.getByRole("option", { name: /Mehta Fabrics/ }).click();
  await page.getByRole("button", { name: "Choose products" }).click();
  await page.getByRole("button", { name: "Anarkali Kurti, choose colour and size" }).click();
  await page.getByRole("button", { name: "update stock for Anarkali Kurti Silver S" }).click();
  await page.getByLabel("How many to add").fill("40");
  await page.getByRole("button", { name: "Save stock" }).click();
  await expect(page.getByRole("dialog", { name: /Anarkali Kurti, Silver and size/ }).getByRole("button", { name: "update stock for Anarkali Kurti Silver S" })).toContainText("40");
  expect(sent).toMatchObject({ godownId: "g1", lines: [{ variantId: "z1", qty: 40 }] });
});

test("sales: scan box on the page, each scan adds one piece and warns when stock is short", async ({ page }) => {
  await boot(page);
  await page.route("**/teams/t1/sales/items*", (r) => r.fulfill({ json: [{ variantId: "s1", sku: "S1", label: "AK Red S", designNo: "AK-1", name: "Anarkali Kurti", colour: "Red", size: "S", hex: null, rate: 500, taxPct: 5, stock: 1 }] }));
  await page.goto("/app/invoices/new");
  await page.getByLabel("Customer", { exact: true }).click();
  await page.getByRole("option", { name: /Mehta Fabrics/ }).click();
  const scan = page.getByLabel("Scan barcode or SKU");
  await scan.fill("S1"); await scan.press("Enter");
  await expect(page.getByRole("status").filter({ hasText: "Anarkali Kurti" })).toContainText(": 1");
  await scan.fill("S1"); await scan.press("Enter");
  await expect(page.getByLabel("Quantity of Anarkali Kurti Red")).toHaveValue("2");
  await expect(page.getByRole("status").filter({ hasText: "only 1 in stock" })).toBeVisible();
});

test("order page: pack, then deliver once it is billed, one button for each step, undo, and there is no return button", async ({ page }) => {
  await boot(page);
  const sent: unknown[] = []; let fulfil = "to_pack", related: object[] = [];
  const order = () => full({ id: "o1", kind: "order", number: "SO-0007", fulfil, related });
  await page.route("**/teams/t1/sales/docs/o1", (r) => r.fulfill({ json: order() }));
  await page.route("**/teams/t1/sales/docs/d1", (r) => r.fulfill({ json: full() }));
  await page.route("**/teams/t1/sales/docs/o1/fulfil", (r) => { const b = r.request().postDataJSON() as { status: string }; sent.push(b); fulfil = b.status; return r.fulfill({ json: order() }); });
  await page.goto("/app/sales-orders/o1");
  const delivery = (t: string) => expect(page.locator(".sl-rows .tr").filter({ hasText: /^Delivery/ })).toHaveText(`Delivery${t}`);
  await delivery("To pack");
  await expect(page.getByText("Return goods, make sale return")).toHaveCount(0);
  await page.getByRole("button", { name: "Mark packed, ready to ship" }).click();
  await delivery("Packed, ready to ship");
  // Nothing is billed yet, so it cannot be marked delivered.
  await expect(page.getByText("Make the bill before marking this order delivered.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Mark delivered" })).toHaveCount(0);
  related = [{ id: "d1", kind: "invoice", book: "gst", number: "INV-0451", status: "confirmed", total: 45302 }];
  await page.reload();
  await page.getByRole("button", { name: "Mark delivered" }).click();
  await delivery("Delivered");
  await page.getByRole("button", { name: "Undo delivered" }).click();
  await delivery("To pack");
  expect(sent).toEqual([{ status: "ready" }, { status: "delivered" }, { status: "to_pack" }]);
});

test("sale return: the returned piece is scanned and the order's bill links to it", async ({ page }) => {
  await boot(page);
  let sent: Record<string, unknown> | undefined;
  await page.route("**/teams/t1/sales/docs/d1", (r) => r.fulfill({ json: full() }));
  await page.route("**/teams/t1/sales/docs/d1/credit-note", (r) => { sent = r.request().postDataJSON(); return r.fulfill({ status: 201, json: full({ id: "c1", kind: "credit_note" }) }); });
  await page.goto("/app/credit-notes/new?invoice=d1");
  const scan = page.getByLabel("Scan returned piece");
  await scan.fill("CP-1042-IND"); await scan.press("Enter"); await scan.fill("CP-1042-IND"); await scan.press("Enter");
  await expect(page.getByLabel("Return of Cotton Poplin Dobby Indigo")).toHaveValue("2");
  await page.getByLabel("Reason").fill("Colour fade, 2 m returned");
  await page.getByRole("button", { name: "Save sale return" }).click();
  await expect.poll(() => sent).toMatchObject({ lines: [{ variantId: "v1", qty: 2 }] });
});

test("bill page shows which goods came back and the sale return", async ({ page }) => {
  await boot(page);
  await page.route("**/teams/t1/sales/docs/d1", (r) => r.fulfill({ json: full({ credited: { v1: 5 }, lines: [{ ...full().lines[0]!, unit: "m" }], related: [{ id: "c1", kind: "credit_note", book: "gst", number: "CN-0003", status: "confirmed", total: 777 }] }) }));
  await page.goto("/app/invoices/d1");
  await expect(page.getByText("5 of 120 returned")).toBeVisible();
  await expect(page.getByRole("link", { name: "Sale return CN-0003" }).first()).toBeVisible();
  await expect(page.getByText("5 m, sale return made")).toBeVisible();
});

test("bill: Download PDF makes a real PDF, and the print view shows the bill", async ({ page }) => {
  await boot(page);
  await page.route("**/teams/t1/sales/docs/d1", (r) => r.fulfill({ json: full() }));
  await page.goto("/app/invoices/d1");
  const [dl] = await Promise.all([page.waitForEvent("download"), pageAction(page, "Download PDF")]);
  expect(dl.suggestedFilename()).toBe("INV-0451.pdf");
  const bytes = await (await import("node:fs/promises")).readFile((await dl.path())!);
  expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
  expect(bytes.length).toBeGreaterThan(5000);
  await page.goto("/app/invoices/d1/print");
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".sl-inv").first()).toBeVisible();
  await expect(page.locator(".sl-inv").getByText("INV-0451").first()).toBeVisible();
});

test("bill print: amount in words, balance due, bank details and a UPI QR for what is still owed; Print opens the print sheet at once", async ({ page }, info) => {
  await boot(page);
  await page.route("**/teams/t1/print-profile", (r) => r.fulfill({ json: { branding: null, company: { ...company, bankName: "State Bank of India", bankHolder: "Shree Ganesh Textiles", bankAccount: "00112233445", bankIfsc: "SBIN0001234", upiId: "shreeganesh@sbi" } } }));
  await page.route("**/teams/t1/sales/docs/d1", (r) => r.fulfill({ json: { ...full(), paid: 1000, outstanding: 1330 } }));
  await page.addInitScript(() => { (window as unknown as { printed: number }).printed = 0; window.print = () => { (window as unknown as { printed: number }).printed++; }; });
  await page.goto("/app/invoices/d1/print?auto=1");
  const paper = page.locator(".sl-inv").first();
  await expect(paper.getByText("Amount in words:")).toBeVisible();
  await expect(paper.getByText(/Rupees .* only/)).toBeVisible();
  await expect(paper.getByText("Balance due")).toBeVisible();
  await expect(paper.getByText("A/c 00112233445 · IFSC SBIN0001234")).toBeVisible();
  await expect(paper.getByAltText(/Scan to pay/)).toBeVisible();
  await reportShot(page, info, "bill paper");
  await expect.poll(() => page.evaluate(() => (window as unknown as { printed: number }).printed)).toBe(1);
  await page.goto("/app/invoices/d1/print");
  await expect(page.locator(".sl-inv").first()).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { printed: number }).printed)).toBe(0);
});

test("a product sold by the piece says pcs on the paper and in the stock line, not metres", async ({ page }) => {
  await boot(page);
  await page.route("**/teams/t1/sales/docs/d1", (r) => r.fulfill({ json: { ...full(), lines: full().lines.map((l) => ({ ...l, unit: "pcs" })) } }));
  await page.goto("/app/invoices/d1");
  await expect(page.locator(".sl-inv").getByRole("columnheader", { name: "Qty (pcs)" })).toBeVisible();
  await expect(page.getByText(/Reduced by \d+ pcs/)).toBeVisible();
});

test("receive payment: choosing UPI, bank, cheque or card puts the money in a bank account; cash goes to cash", async ({ page }, info) => {
  await boot(page);
  await page.route("**/teams/t1/sales/docs/d1", (r) => r.fulfill({ json: { ...full(), outstanding: 45302, paid: 0 } }));
  await page.route("**/teams/t1/accounts", (r) => r.fulfill({ json: [{ id: "a1", name: "Cash in hand", kind: "cash", book: "gst", openingAmount: 0, openingDate: "2026-04-01", archived: false }, { id: "a2", name: "State Bank", kind: "bank", book: "gst", openingAmount: 0, openingDate: "2026-04-01", archived: false }] }));
  let sent: Record<string, unknown> = {};
  await page.route("**/teams/t1/payments", (r) => { sent = r.request().postDataJSON(); return r.fulfill({ status: 201, json: paidTo("d1", "INV-0451", 45302) }); });
  await page.goto("/app/invoices/d1");
  await page.getByRole("button", { name: "Receive payment" }).first().click();
  const dlg = page.getByRole("dialog", { name: "Receive payment" });
  await expect(dlg.getByLabel("Into")).toHaveText("Cash in hand"); // cash by default
  await dlg.getByRole("radio", { name: "UPI" }).click();
  await expect(dlg.getByLabel("Into")).toHaveText("State Bank");
  await reportShot(page, info, "receive upi");
  await dlg.getByRole("radio", { name: "Cash" }).click();
  await expect(dlg.getByLabel("Into")).toHaveText("Cash in hand");
  await dlg.getByRole("radio", { name: "Card" }).click();
  await expect(dlg.getByLabel("Into")).toHaveText("State Bank");
  await dlg.getByRole("button", { name: /^Receive/ }).click();
  await expect.poll(() => sent.accountId).toBe("a2");
  expect(sent.mode).toBe("card");
  await expect(dlg).toBeHidden();
});

test("share on WhatsApp sends the PDF file itself where the device can share files", async ({ page }) => {
  await boot(page);
  await page.addInitScript(() => {
    const w = window as unknown as { shared?: { name: string; type: string; size: number; text: string } };
    Object.defineProperty(navigator, "canShare", { value: () => true, configurable: true });
    Object.defineProperty(navigator, "share", { value: async (d: { files: File[]; text: string }) => { w.shared = { name: d.files[0]!.name, type: d.files[0]!.type, size: d.files[0]!.size, text: d.text }; }, configurable: true });
  });
  await page.route("**/teams/t1/sales/docs/d1", (r) => r.fulfill({ json: full() }));
  await page.goto("/app/invoices/d1");
  await page.getByRole("button", { name: "Share" }).click();
  await page.getByRole("dialog", { name: "Share INV-0451" }).getByRole("button", { name: "Open WhatsApp" }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { shared?: { name: string } }).shared?.name)).toBe("INV-0451.pdf");
  const shared = await page.evaluate(() => (window as unknown as { shared: { type: string; size: number; text: string } }).shared);
  expect(shared).toMatchObject({ type: "application/pdf" });
  expect(shared.size).toBeGreaterThan(5000);
  expect(shared.text).toContain("INV-0451");
});

test("printing a list gives a clean table: no filters or buttons, only the ticked rows", async ({ page }) => {
  await boot(page);
  await page.route("**/teams/t1/sales/docs?*", (r) => r.fulfill({ json: { items: [item(), item({ id: "d2", number: "INV-0450", partyName: "Rajesh Garments", total: 28640 }), item({ id: "d3", number: "INV-0449", total: 3250 })], nextCursor: null } }));
  await page.goto("/app/invoices");
  await expect(page.getByRole("link", { name: "INV-0451" })).toBeVisible();
  await page.getByRole("checkbox", { name: "Select row" }).nth(1).check();
  await page.emulateMedia({ media: "print" });
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await expect(page.getByRole("button", { name: "Export" })).toBeHidden();
  await expect(page.getByRole("button", { name: "Row actions" }).first()).toBeHidden();
  await expect(page.getByRole("link", { name: "INV-0450" })).toBeVisible();
  await expect(page.getByRole("link", { name: "INV-0451" })).toBeHidden();
  await expect(page.locator(".pm-what")).toContainText("1 selected");
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  await page.emulateMedia({ media: "screen" });
  await expect(page.getByRole("link", { name: "INV-0451" })).toBeVisible();
});

test("Share on WhatsApp uses your approved template with the same name, and attaches the PDF", async ({ page }) => {
  await boot(page);
  let sent: { templateId?: string; vars?: string[]; buttonVars?: string[]; file?: { filename: string; mime: string } } = {};
  const tpl = { id: "tp1", name: "invoice", language: "en", category: "UTILITY", status: "approved", headerText: "", headerFormat: "DOCUMENT", body: "Hello {{1}}, invoice {{2}} for {{3}} is attached.", footer: "", examples: ["Deco", "INV/1", "₹1"], rejectReason: "", updatedAt: "2026-01-01T00:00:00Z", unsupported: "", buttons: [{ type: "URL", text: "Pay now", url: "https://pay.example.com/{{1}}" }] };
  await page.route("**/teams/t1/sales/docs/d1", (r) => r.fulfill({ json: full() }));
  await page.route("**/teams/t1/whatsapp/status", (r) => r.fulfill({ json: { connected: true, displayNumber: "+1", verifiedName: "T", sentThisMonth: 0, receivedThisMonth: 0, webhook: null, recent: [] } }));
  await page.route("**/teams/t1/whatsapp/templates", (r) => r.fulfill({ json: [tpl] }));
  await page.route("**/teams/t1/whatsapp/conversations/*/template", (r) => { sent = r.request().postDataJSON(); return r.fulfill({ json: { peer: "x", messages: [] } }); });
  await page.goto("/app/invoices/d1");
  await page.getByRole("button", { name: "Share" }).click();
  const dlg = page.getByRole("dialog", { name: "Share INV-0451" });
  await expect(dlg.getByText("approved template")).toBeVisible();
  await expect(dlg.getByLabel("Variable {{2}}")).toHaveValue("INV-0451");
  await dlg.getByRole("button", { name: "Send now" }).click();
  await expect(dlg.getByText(/Sent to \+/)).toBeVisible();
  expect(sent.templateId).toBe("tp1");
  expect(sent.vars?.[1]).toBe("INV-0451");
  expect(sent.buttonVars).toEqual(["d1"]);
  expect(sent.file?.mime).toBe("application/pdf");
});

test("an estimate can carry the CH share from the start: it shows two bills (GST and CH) and saves the percentage", async ({ page }) => {
  await boot(page, true);
  let posted: Record<string, unknown> | null = null;
  await page.route("**/teams/t1/sales/docs", (r) => { if (r.request().method() === "POST") { posted = r.request().postDataJSON(); return r.fulfill({ status: 201, json: { id: "q9" } }); } return r.fulfill({ json: { items: [], nextCursor: null } }); });
  await page.route("**/teams/t1/sales/docs?*", (r) => r.fulfill({ json: { items: [], nextCursor: null } }));
  await page.goto("/app/quotations/new");
  await page.getByLabel("Customer", { exact: true }).click();
  await page.getByRole("option", { name: /Mehta Fabrics/ }).click();
  await page.getByLabel("Add item").click();
  await page.getByRole("option", { name: /Cotton Poplin Dobby/ }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByLabel("CH share %")).toBeVisible();
  await expect(page.getByText("Bill this fully in the CH book")).toHaveCount(0);
  await page.getByLabel("CH share %").fill("40");
  await expect(page.getByText("GST bill total")).toBeVisible();
  await expect(page.getByTestId("ch-total")).toBeVisible();
  await page.getByLabel("CH share %").blur(); // on a phone the Save bar steps aside while a field is being typed in
  await page.getByRole("button", { name: "Save estimate" }).click();
  await expect.poll(() => posted).toMatchObject({ chPercent: 40 });
});

test("a split sale: the GST bill page offers the CH bill, with Receive payment on it", async ({ page }) => {
  await boot(page, true);
  await page.route("**/teams/t1/sales/docs/d1", (r) => r.fulfill({ json: { ...full(), pairId: "d2" } }));
  await page.route("**/teams/t1/sales/docs/d2", (r) => r.fulfill({ json: { ...full(), id: "d2", number: "CHB-0007", book: "ch", status: "confirmed", total: 4000, outstanding: 4000, paid: 0, pairId: "d1" } }));
  await page.goto("/app/invoices/d1");
  await expect(page.getByRole("button", { name: /Receive payment on CH bill/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Open the CH bill CHB-0007/ })).toBeVisible();
});

test("paying the CH bill from the bill page makes the Cash (CH) account, records it and refreshes the button", async ({ page }) => {
  await boot(page, true);
  let paid = false, made = false, body: Record<string, unknown> | null = null;
  await page.route("**/teams/t1/sales/docs/d1", (r) => r.fulfill({ json: { ...full(), pairId: "d2" } }));
  await page.route("**/teams/t1/sales/docs/d2", (r) => r.fulfill({ json: { ...full(), id: "d2", number: "CHB-0007", book: "ch", status: "confirmed", total: 4000, outstanding: paid ? 0 : 4000, paid: paid ? 4000 : 0, pairId: "d1" } }));
  await page.route("**/teams/t1/accounts", (r) => { if (r.request().method() === "POST") { made = true; return r.fulfill({ json: [{ id: "a9", name: "Cash (CH)", kind: "cash", book: "ch", openingAmount: 0, openingDate: "2026-04-01", archived: false }] }); } return r.fulfill({ json: [] }); });
  await page.route("**/teams/t1/payments", (r) => { if (r.request().method() === "POST") { paid = true; body = r.request().postDataJSON(); return r.fulfill({ status: 201, json: paidTo("d2", "CHB-0007", 4000) }); } return r.fallback(); });
  await page.goto("/app/invoices/d1");
  await page.getByRole("button", { name: /Receive payment on CH bill/ }).click();
  await expect(page.getByRole("button", { name: /^Receive ₹/ })).toBeVisible();
  await expect.poll(() => made).toBe(true);
  await page.getByRole("button", { name: /^Receive ₹/ }).click();
  await expect.poll(() => body).toMatchObject({ book: "ch", accountId: "a9", againstId: "d2" });
  await expect(page.getByRole("button", { name: /Receive payment on CH bill/ })).toHaveCount(0);
});

test("bill page: the challan already made is shown instead of the make button; a part challan offers the rest", async ({ page }) => {
  await boot(page);
  const doc = full(), total = doc.lines.reduce((a: number, l: { qty: number }) => a + l.qty, 0), first = doc.lines[0]!;
  const ch = { id: "ch1", number: "CH-0007", date: "2026-12-08", partyId: "p1", partyName: "Mehta Fabrics", docId: "d1", docNumber: "INV-0451", transporterName: null, lrNo: "" };
  let rows: object[] = [], sent = 0;
  await page.route("**/teams/t1/sales/docs/d1", (r) => r.fulfill({ json: doc }));
  await page.route("**/teams/t1/challans/for-doc/d1", (r) => r.fulfill({ json: { rows, left: Object.fromEntries(doc.lines.map((l: { id: string; qty: number }, i: number) => [l.id, sent === total ? 0 : i === 0 ? l.qty - sent : l.qty])) } }));
  const make = page.getByRole("link", { name: "Make delivery challan" }), rest = page.getByRole("link", { name: "Make challan for the rest" }), made = page.getByRole("link", { name: /CH-0007/ });
  await page.goto("/app/invoices/d1");
  await expect(make).toBeVisible();
  rows = [{ ...ch, status: "open", qty: total }]; sent = total;
  await page.reload();
  await expect(made).toHaveAttribute("href", "/app/challans/ch1");
  await expect(make).toHaveCount(0); await expect(rest).toHaveCount(0);
  await shot(page, "InvoiceChallanMade");
  await page.goto("/app/challans/new?doc=d1");
  await expect(page.getByText(/already on a delivery challan/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Make challan" })).toHaveCount(0);
  await page.goto("/app/invoices/d1");
  rows = []; sent = 0;
  await page.reload();
  await expect(make).toBeVisible(); await expect(made).toHaveCount(0);
  rows = [{ ...ch, status: "open", qty: 1 }]; sent = 1;
  await page.reload();
  await expect(made).toBeVisible();
  await rest.click();
  await expect(page.getByText(/already on a challan 1/).first()).toBeVisible();
  await expect(page.getByRole("spinbutton", { name: /^Quantity/ }).first()).toHaveValue(String(first.qty - 1));
});

test("counter receipt: the page is 80 mm wide and as long as the receipt, so it prints on one page", async ({ page }) => {
  await boot(page);
  const d = full(), l = d.lines[0]!;
  await page.route("**/teams/t1/sales/docs/d1", (r) => r.fulfill({ json: { ...d, lines: Array.from({ length: 30 }, (_, i) => ({ ...l, id: `l${i}` })) } }));
  await page.goto("/app/invoices/d1/print?receipt=1&pos=1");
  const size = () => page.evaluate(() => Array.from(document.querySelectorAll("style")).map((x) => /size:80mm (\d+)mm/.exec(x.textContent ?? "")?.[1]).find(Boolean));
  await expect.poll(size).toBeTruthy();
  const paper = (Number(await size()) * 96) / 25.4;
  await page.emulateMedia({ media: "print" });
  const h = (await page.locator(".rcpt-paper").boundingBox())!.height;
  expect(h + 22).toBeLessThanOrEqual(paper); // 22 px: the 3 mm margins
  expect(paper - h).toBeLessThan(60);
});

test("point of sale: each product has its own discount and GST rate, and the whole-bill discount comes on top", async ({ page }) => {
  await boot(page);
  let inv: { lines: object[] } | null = null;
  await page.route("**/teams/t1/parties/search*", (r) => r.fulfill({ json: [{ ...customer, id: "w1", name: "Cash sale", gstin: "" }] }));
  await page.route("**/teams/t1/accounts", (r) => r.fulfill({ json: [] }));
  await page.route("**/teams/t1/sales/invoices", (r) => { inv = r.request().postDataJSON(); return r.fulfill({ status: 201, json: full() }); });
  await page.route("**/teams/t1/sales/docs/d1", (r) => r.fulfill({ json: full() }));
  await page.route("**/teams/t1/sales/items*", (r) => r.fulfill({ json: [{ ...items[0], rate: 1000 }, { ...items[1], rate: 500 }, { ...items[1], variantId: "v3", designNo: "SL-1", name: "Silk Saree", colour: "Gold", rate: 3000, slabLimit: 2500, slabPct: 18 }] }));
  await page.goto("/app/pos");
  await page.getByRole("button", { name: "Add Cotton Poplin Dobby Indigo" }).click();
  await page.getByRole("button", { name: "Add Rayon Crepe Wine" }).click();
  await page.getByLabel("Discount % of Cotton Poplin Dobby Indigo").fill("10");
  await page.getByLabel("GST % of Rayon Crepe Wine").selectOption("12");
  // 1000 less 10% = 900 + 5% = 945; 500 + 12% = 560
  await expect(page.getByTestId("total")).toHaveText("₹1,505");
  await page.getByLabel("Discount percent").fill("10");
  // 810 + 40.50 + 450 + 54 = 1354.50, rounded
  await expect(page.getByTestId("total")).toHaveText("₹1,355");
  await page.getByRole("button", { name: "Add Silk Saree Gold" }).click();
  await expect(page.getByLabel("GST % of Silk Saree Gold")).toHaveValue("18");
  await expect(page.getByLabel("GST % of Silk Saree Gold")).toBeDisabled();
  await page.getByLabel("Discount % of Silk Saree Gold").fill("20"); // now 2,160 a piece, under the limit
  await expect(page.getByLabel("GST % of Silk Saree Gold")).toHaveValue("5");
  if (process.env.SHOT_DIR) await page.locator("#pos-bill").screenshot({ path: `${process.env.SHOT_DIR}/pos-${test.info().project.name}.png` });
  expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
  await page.getByRole("button", { name: /^Take payment/ }).click();
  await expect.poll(() => inv?.lines).toMatchObject([{ variantId: "v1", rate: 1000, taxPct: 5, discPct: 19 }, { variantId: "v2", taxPct: 12, discPct: 10 }, { variantId: "v3", taxPct: 5, discPct: 28 }]);
});

test("a saved bill is corrected: prefilled, same number, sent to the edit call, money received explained", async ({ page }) => {
  await boot(page);
  let sent: Record<string, unknown> | null = null;
  const d = full({ kind: "invoice", id: "d1", number: "INV-0451", total: 18648, subtotal: 17760, tax: 888, igst: 888, roundOff: 0, paid: 10000, outstanding: 8648, godownId: "g1", termsDays: 30, editBlock: null, charges: [], supplyType: "sez_with_tax" });
  await page.route("**/teams/t1/sales/docs/d1", (r) => r.fulfill({ json: d }));
  await page.route("**/teams/t1/sales/invoices/d1", (r) => { expect(r.request().method()).toBe("PUT"); sent = r.request().postDataJSON(); return r.fulfill({ json: { ...d, total: 7770 } }); });
  await page.goto("/app/invoices/new?edit=d1");
  await expect(page.getByRole("heading", { name: "Edit bill INV-0451" })).toBeVisible();
  const qty = page.getByLabel("Quantity of Cotton Poplin Dobby Indigo");
  await expect(qty).toHaveValue("120");
  await qty.fill("50"); await page.getByRole("heading", { name: "When you save" }).click(); // on a phone the Save bar comes back once typing is over
  await expect(page.getByText("₹18,648 to ₹7,770")).toBeVisible();
  await expect(page.getByText("The new total is less, so ₹2,230 is kept as the customer's advance.")).toBeVisible();
  await clean(page);
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect.poll(() => sent).not.toBeNull(); // saved in one press: no second box, no new payment
  expect(sent).toMatchObject({ partyId: "p1", godownId: "g1", date: "2026-12-07", book: "gst", chPercent: 0, supplyType: "sez_with_tax", lines: [{ variantId: "v1", qty: 50, rate: 148 }] });
});

test("a bill that cannot be changed says why", async ({ page }) => {
  await boot(page);
  const why = "Sale return CN-1 was made against this bill. Cancel it first, then change the bill.";
  await page.route("**/teams/t1/sales/docs/d1", (r) => r.fulfill({ json: full({ kind: "invoice", related: [], editBlock: why }) }));
  await page.goto("/app/invoices/d1");
  if ((page.viewportSize()?.width ?? 1280) < 700) { await page.getByRole("button", { name: "More actions" }).click(); await page.getByRole("menuitem", { name: "Edit", exact: true }).click(); }
  else await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "This bill cannot be changed" })).toContainText(why);
  await page.getByRole("button", { name: "OK" }).click();
  await page.goto("/app/invoices/new?edit=d1");
  await expect(page.getByText(why)).toBeVisible();
  await expect(page.getByRole("button", { name: "Save changes" })).toBeDisabled();
});

test("a product that is not there is made inside the bill, and a typed price changes the tax and total", async ({ page }) => {
  await boot(page);
  const lamp = { variantId: "n1", sku: "DESK-LAMP", label: "Desk Lamp", designNo: "DESK-LAMP", name: "Desk Lamp", colour: "", size: "", hex: "", rate: 100, taxPct: 5, stock: 0, unit: "", service: true };
  let made: Record<string, unknown> = {};
  await page.route("**/teams/t1/sales/items*", (r) => r.fulfill({ json: r.request().url().includes("ids=n1") ? [lamp] : [] }));
  await page.route("**/teams/t1/masters/sizes", (r) => r.fulfill({ json: [{ id: "s1", name: "Standard", archived: false }] }));
  await page.route("**/teams/t1/products", (r) => { if (r.request().method() !== "POST") return r.fallback(); made = r.request().postDataJSON(); return r.fulfill({ status: 201, json: { id: "p9", variants: [{ id: "n1" }] } }); });
  await page.goto("/app/invoices/new");
  await page.getByLabel("Customer", { exact: true }).click();
  await page.getByRole("option", { name: /Mehta Fabrics/ }).click();
  await page.getByRole("combobox", { name: "Add item" }).fill("Desk Lamp");
  await page.getByRole("button", { name: 'Add "Desk Lamp" as a new item' }).click();
  const dlg = page.getByRole("dialog", { name: "New item" });
  await dlg.getByRole("button", { name: "Save and add to bill" }).click();
  await expect(dlg.getByRole("alert")).toHaveText("Type the sale price.");
  await dlg.getByLabel(/^Sale price/).fill("100");
  await dlg.getByRole("button", { name: "Save and add to bill" }).click();
  const price = page.getByLabel(/^Price of Desk Lamp/);
  await expect(price).toHaveValue("100");
  expect(made).toMatchObject({ name: "Desk Lamp", priceWholesale: 100, trackStock: false, sizeIds: ["s1"] });
  await price.fill("200"); await price.blur();
  await expect(page.getByTestId("totals")).toContainText("₹210.00");
  await expect(page).toHaveURL(/invoices\/new/);
});
