import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { shot } from "./report";

const tokenPair = { accessToken: "a", refreshToken: "r", expiresIn: 900 };
async function boot(page: Page, role = "owner", verified = true) {
  await page.addInitScript((t) => localStorage.setItem("dhagabook.tokens", JSON.stringify(t)), tokenPair);
  await page.route("**/auth/me", (r) => r.fulfill({ json: { userId: "u1", email: "asha@example.com", emailVerified: verified, teamId: "t1" } }));
  await page.route("**/teams", (r) => r.fulfill({ json: [{ id: "t1", name: "Asha Textiles", role, ch: false, chManager: false }] }));
}
const clean = async (page: Page) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
  const axe = await new AxeBuilder({ page }).analyze();
  expect(axe.violations.filter((v) => v.impact === "critical" || v.impact === "serious")).toEqual([]);
};

test("team: roles use shop words with a plain description, an invite gives a link to send on WhatsApp, waiting invites can be cancelled", async ({ page }, info) => {
  await boot(page);
  let pending = [{ id: "i1", email: "ravi@example.com", role: "salesperson", expiresAt: "2026-12-17T10:00:00Z" }];
  let revoked = "";
  await page.route("**/teams/t1/members", (r) => r.fulfill({ json: [{ userId: "u1", name: "Asha", email: "asha@example.com", role: "owner", chAccess: true, chManager: true }, { userId: "u2", name: "Mohan", email: "mohan@example.com", role: "staff", chAccess: false, chManager: false }] }));
  await page.route("**/teams/t1/invites", (r) => (r.request().method() === "POST" ? r.fulfill({ status: 201, json: { id: "i2", link: "https://app.example.com/invite?token=abc", mailed: false } }) : r.fulfill({ json: pending })));
  await page.route("**/teams/t1/invites/i1", (r) => { revoked = r.request().url(); pending = []; return r.fulfill({ status: 204, body: "" }); });
  await page.goto("/app/team");
  await expect(page.getByRole("option", { name: "Godown keeper" })).toHaveCount(2); // member row and invite form
  await expect(page.getByText("Stock, goods in and out.")).toBeVisible();
  await page.getByLabel("Role", { exact: true }).selectOption("salesperson");
  await expect(page.getByText(/Sales, customers, products, follow-ups/)).toBeVisible();
  await expect(page.getByText("ravi@example.com")).toBeVisible();
  await page.getByLabel("Email").fill("new@example.com");
  await page.getByRole("button", { name: "Send invite" }).click();
  await expect(page.getByText(/could not be sent to new@example.com/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Send on WhatsApp" })).toHaveAttribute("href", /wa\.me\/\?text=.*invite%3Ftoken%3Dabc/);
  await shot(page, info, "team invite");
  await page.getByRole("button", { name: "Cancel invite for ravi@example.com" }).click();
  await expect.poll(() => revoked).toContain("/invites/i1");
  await clean(page);
});

test("notifications: built from overdue, cheques and stock; Mark all as read clears them", async ({ page }, info) => {
  await boot(page, "owner", false);
  await page.route("**/teams/t1/reports/ageing*", (r) => r.fulfill({ json: [{ partyId: "p1", name: "Mehta", notDue: 0, d1_30: 10000, d31_60: 20000, d61_90: 0, d90: 0, total: 30000 }] }));
  await page.route("**/teams/t1/payments-summary*", (r) => r.fulfill({ json: { received: 0, receivedCount: 0, paid: 0, paidCount: 0, chequesPending: 42000, chequesPendingCount: 2 } }));
  await page.route("**/teams/t1/stock/overview*", (r) => r.fulfill({ json: { kpis: { stockValue: 0, totalOnHand: 0, designs: 0, belowAlert: 3, slowMoving: 1 }, items: [], nextOffset: null } }));
  await page.goto("/app/notifications");
  await expect(page.getByText("₹30,000 is overdue")).toBeVisible();
  await expect(page.getByText("2 cheques waiting to clear")).toBeVisible();
  await expect(page.getByText("3 designs are below the alert level")).toBeVisible();
  await expect(page.getByRole("link", { name: "Chase payments" })).toHaveAttribute("href", "/app/followups");
  await shot(page, info, "notifications");
  await page.getByRole("button", { name: "Stock", exact: true }).click();
  await expect(page.getByText("₹30,000 is overdue")).toBeHidden();
  await page.getByRole("button", { name: "All", exact: true }).click();
  await page.getByRole("button", { name: "Mark all as read" }).click();
  await expect(page.getByText("You are all caught up.")).toBeVisible();
  await clean(page);
});

test("billing a new customer: type a name that is not there and add it from the list", async ({ page }) => {
  await boot(page);
  let made = "";
  await page.route("**/teams/t1/parties/search*", (r) => r.fulfill({ json: [] }));
  await page.route("**/teams/t1/parties?*", (r) => (r.request().method() === "POST" ? r.fulfill({ json: { id: "pn", name: "Kiran Stores", kinds: ["customer"], phone: "", city: "", gstin: "" } }) : r.fulfill({ json: { items: [], nextCursor: null } })));
  await page.route("**/teams/t1/parties", (r) => { if (r.request().method() === "POST") { made = r.request().postData() ?? ""; return r.fulfill({ status: 201, json: { id: "pn", name: "Kiran Stores", kinds: ["customer"], phone: "", city: "", gstin: "" } }); } return r.fallback(); });
  await page.route("**/teams/t1/sales/party-context*", (r) => r.fulfill({ json: null }));
  await page.route("**/teams/t1/masters/**", (r) => r.fulfill({ json: [] }));
  await page.goto("/app/invoices/new");
  await page.getByLabel("Customer", { exact: true }).fill("Kiran Stores");
  await page.getByRole("option", { name: /Add “Kiran Stores” as a new customer/ }).click();
  await expect.poll(() => made).toContain("Kiran Stores");
  await expect(page.getByLabel("Customer", { exact: true })).toHaveValue("Kiran Stores");
});

test("leads and follow-ups can be deleted from the row menu, with a designed confirm box", async ({ page }, info) => {
  await boot(page);
  let leads = [{ id: "L1", name: "Fashion Hub", phone: "9876500000", source: "Walk-in", interest: "Poplin", stage: "new", ownerName: "Ravi", note: "", createdAt: "2026-12-01T10:00:00Z" }];
  let fus = [{ id: "F1", partyName: "Fashion Hub", leadId: "L1", dueAt: "2026-12-08T15:00:00Z", about: "Send quotation", kind: "call", ownerName: "Ravi", done: false, doneAt: null }];
  const gone: string[] = [];
  await page.route("**/teams/t1/leads", (r) => r.fulfill({ json: leads }));
  await page.route("**/teams/t1/leads/L1", (r) => { gone.push("lead"); leads = []; return r.fulfill({ status: 204, body: "" }); });
  await page.route("**/teams/t1/followups", (r) => r.fulfill({ json: fus }));
  await page.route("**/teams/t1/followups/F1", (r) => { gone.push("followup"); fus = []; return r.fulfill({ status: 204, body: "" }); });
  await page.goto("/app/leads");
  await page.getByRole("button", { name: "Row actions" }).click();
  await page.getByRole("menuitem", { name: "Delete lead" }).click();
  const dlg = page.getByRole("dialog", { name: "Delete Fashion Hub?" });
  await shot(page, info, "delete lead");
  await dlg.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("No leads here yet.")).toBeVisible();
  await page.goto("/app/followups");
  await page.getByRole("tab", { name: "Overdue" }).or(page.getByRole("button", { name: "Overdue" })).first().click();
  await page.getByRole("button", { name: "Row actions" }).first().click();
  await page.getByRole("menuitem", { name: "Delete follow-up" }).click();
  await page.getByRole("dialog", { name: "Delete this follow-up?" }).getByRole("button", { name: "Delete" }).click();
  await expect.poll(() => gone).toEqual(["lead", "followup"]);
});

test("cash and bank: an account can be renamed, archived or deleted from Manage accounts", async ({ page }, info) => {
  await boot(page);
  let renamed: unknown; let removed = false;
  const accs = [{ id: "a1", name: "Cash in hand", kind: "cash", book: "gst", balance: 12000, last4: "", note: "", lastMatchedAt: null }, { id: "a2", name: "State Bank", kind: "bank", book: "gst", balance: 50000, last4: "1234", note: "", lastMatchedAt: null }];
  await page.route("**/teams/t1/accounts/balances", (r) => r.fulfill({ json: accs }));
  await page.route("**/teams/t1/bank-entries", (r) => r.fulfill({ json: [] }));
  await page.route("**/teams/t1/accounts/a2", (r) => { if (r.request().method() === "PATCH") { renamed = r.request().postDataJSON(); return r.fulfill({ json: [] }); } removed = true; return r.fulfill({ status: 204, body: "" }); });
  await page.goto("/app/cash-bank");
  const card = page;
  await card.getByRole("row", { name: /State Bank/ }).getByRole("button", { name: "Row actions" }).click();
  await page.getByRole("menuitem", { name: "Rename" }).click();
  await page.getByRole("dialog", { name: /Rename/ }).getByLabel("Name").fill("HDFC Current");
  await page.getByRole("dialog", { name: /Rename/ }).getByRole("button", { name: "Save" }).click();
  await expect.poll(() => renamed).toEqual({ name: "HDFC Current" });
  await card.getByRole("row", { name: /State Bank/ }).getByRole("button", { name: "Row actions" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await shot(page, info, "delete account");
  await page.getByRole("dialog", { name: "Delete State Bank •••• 1234?" }).or(page.getByRole("dialog", { name: /Delete State Bank/ })).getByRole("button", { name: "Delete" }).click();
  await expect.poll(() => removed).toBe(true);
});
