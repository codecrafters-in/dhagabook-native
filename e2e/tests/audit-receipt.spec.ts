import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { shot } from "./report";

const tokenPair = { accessToken: "a", refreshToken: "r", expiresIn: 900 };
const pay = { id: "pm1", kind: "receipt", book: "gst", number: "RCT-0191", partyId: "p1", partyName: "Rajesh Garments", accountId: "a2", amount: 28640, deduction: 0, deductionKind: "", advanceLeft: 640, date: "2026-12-07", note: "", status: "confirmed", cancelReason: "", mode: "upi", reference: "UTR4021", chequeStatus: null, allocations: [{ target: "invoice", id: "i1", ref: "INV-0450", amount: 28000 }] };

test("receipt page: details, bank account, linked bill, print, WhatsApp and cancel with reason", async ({ page }, info) => {
  await page.addInitScript((t) => localStorage.setItem("dhagabook.tokens", JSON.stringify(t)), tokenPair);
  await page.route("**/auth/me", (r) => r.fulfill({ json: { userId: "u", email: "a@example.com", emailVerified: true, teamId: "t1" } }));
  await page.route("**/teams", (r) => r.fulfill({ json: [{ id: "t1", name: "Asha Textiles", role: "owner", ch: false, chManager: false }] }));
  await page.route("**/teams/t1/payments/pm1", (r) => r.fulfill({ json: pay }));
  await page.route("**/teams/t1/payments/pm1/cancel", (r) => r.fulfill({ json: { ...pay, status: "cancelled", cancelReason: "Wrong party" } }));
  await page.route("**/teams/t1/accounts", (r) => r.fulfill({ json: [{ id: "a2", name: "State Bank", kind: "bank", book: "gst", openingAmount: 0, openingDate: "2026-04-01", archived: false }] }));
  await page.route("**/teams/t1/parties/p1", (r) => r.fulfill({ json: { id: "p1", name: "Rajesh Garments", phone: "9876543210" } }));
  await page.goto("/app/payments/pm1");
  await expect(page.getByRole("heading", { name: /Receipt RCT-0191/ })).toBeVisible();
  await expect(page.getByTestId("amount")).toHaveText("₹28,640.00");
  await expect(page.getByText("State Bank")).toBeVisible();
  await expect(page.getByRole("link", { name: "INV-0450" })).toHaveAttribute("href", "/app/invoices/i1");
  await expect(page.getByRole("link", { name: "Share on WhatsApp" })).toHaveAttribute("href", /wa\.me\/919876543210/);
  await shot(page, info, "receipt page");
  await page.getByRole("button", { name: "Cancel receipt" }).click();
  await page.getByLabel("Why is it being cancelled?").fill("Wrong party");
  await page.getByRole("button", { name: "Confirm cancel" }).click();
  await expect(page.getByText("Cancelled: Wrong party")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
  const axe = await new AxeBuilder({ page }).analyze();
  expect(axe.violations.filter((v) => v.impact === "critical" || v.impact === "serious")).toEqual([]);
});
