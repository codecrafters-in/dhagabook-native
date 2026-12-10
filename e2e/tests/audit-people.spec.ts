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
