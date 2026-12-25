import { expect, test, type Page } from "@playwright/test";

// Phone layout of the list screens: one Filters button, a floating "+", two-line rows, and a dialog whose Save never leaves the screen.
const item = { id: "pm1", kind: "receipt", book: "gst", number: "RCT-0191", partyId: "p1", partyName: "Rajesh Garments", amount: 28640, deduction: 0, date: "2026-12-07", status: "confirmed", mode: "upi", reference: "", against: "INV-0451", chequeStatus: null };

async function boot(page: Page) {
  await page.addInitScript((t) => localStorage.setItem("dhagabook.tokens", JSON.stringify(t)), { accessToken: "a", refreshToken: "r", expiresIn: 900 });
  await page.route("**/auth/me", (r) => r.fulfill({ json: { userId: "u", email: "asha@example.com", emailVerified: true, teamId: "t1" } }));
  await page.route("**/teams", (r) => r.fulfill({ json: [{ id: "t1", name: "Asha Textiles", role: "owner", ch: false, chManager: false }] }));
  await page.route("**/teams/t1/accounts/balances", (r) => r.fulfill({ json: [] }));
  await page.route("**/teams/t1/payments-summary*", (r) => r.fulfill({ json: { received: 307450, receivedCount: 26, paid: 186200, paidCount: 9, chequesPending: 42000, chequesPendingCount: 1 } }));
  await page.route("**/teams/t1/payments?*", (r) => (r.request().method() === "GET" ? r.fulfill({ json: { items: [item], nextCursor: null } }) : r.fallback()));
}

test("phone: filters sit behind one button, the row is two lines, the + opens the dialog and Save stays on screen", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phone layout only");
  await boot(page);
  await page.goto("/app/payments");
  await expect(page.getByRole("cell", { name: /RCT-0191/ }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "All modes" })).toBeHidden();
  await page.getByRole("button", { name: /^Filters/ }).click();
  await expect(page.getByRole("button", { name: "All modes" })).toBeVisible();
  await page.getByRole("button", { name: /^Filters/ }).click();
  await expect(page.getByRole("button", { name: "All modes" })).toBeHidden();
  await page.getByRole("button", { name: "More actions" }).click(); // Export lives in the page's More menu
  await expect(page.getByRole("menuitem", { name: "Export to CSV" })).toBeVisible();
  await page.keyboard.press("Escape");
  const row = await page.locator("tbody tr").first().boundingBox();
  expect(row!.height).toBeLessThan(90);
  await page.getByRole("button", { name: "Receive payment" }).click();
  const save = await page.getByRole("button", { name: "Save payment" }).boundingBox();
  expect(save!.y + save!.height).toBeLessThanOrEqual(page.viewportSize()!.height);
});
