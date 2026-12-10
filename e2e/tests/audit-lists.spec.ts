import { expect, test } from "@playwright/test";
import { boot, clean } from "./ext-helpers";
import { shot } from "./report";

test("follow-ups: each overdue customer has Call, WhatsApp reminder and Log call, and the name opens the customer", async ({ page }, info) => {
  await boot(page);
  let made = "";
  await page.route("**/teams/t1/followups", (r) => (r.request().method() === "POST" ? (made = r.request().postData() ?? "", r.fulfill({ json: { id: "f9" } })) : r.fulfill({ json: [] })));
  await page.route("**/teams/t1/followups/f9", (r) => r.fulfill({ json: { id: "f9" } }));
  await page.route("**/teams/t1/reports/ageing*", (r) => r.fulfill({ json: [{ partyId: "p1", name: "Mehta Fabrics", notDue: 0, d1_30: 0, d31_60: 30000, d61_90: 0, d90: 0, total: 30000 }] }));
  await page.route("**/teams/t1/parties?*", (r) => r.fulfill({ json: { items: [{ id: "p1", name: "Mehta Fabrics", kinds: ["customer"], phone: "98765 43210", city: "Surat", gstin: "", archived: false }], nextCursor: null } }));
  await page.goto("/app/followups");
  await expect(page.getByRole("link", { name: "Mehta Fabrics", exact: true })).toHaveAttribute("href", "/app/parties/p1");
  await expect(page.getByRole("link", { name: "Call Mehta Fabrics" })).toHaveAttribute("href", "tel:98765 43210");
  const wa = page.getByRole("link", { name: "WhatsApp reminder to Mehta Fabrics" });
  await expect(wa).toHaveAttribute("href", /wa\.me\/919876543210\?text=.*30%2C000/);
  await shot(page, info, "follow-ups actions");
  if (info.project.name === "phone") { // each customer is a card: the column names become small labels and nothing is cut off
    const over = page.locator('td[data-label="Overdue"]').first();
    await expect(over).toBeVisible();
    expect(await over.evaluate((e) => getComputedStyle(e).display)).toBe("flex");
  }
  await clean(page);
  await page.evaluate(() => { document.querySelectorAll("a[target=_blank]").forEach((a) => a.removeAttribute("target")); });
  await page.route("https://wa.me/**", (r) => r.fulfill({ body: "ok" }));
  await wa.click();
  await expect.poll(() => made).toContain("WhatsApp reminder sent");
});

test("day book: rows open their document, the entry number is a link, and a long day is paged", async ({ page }, info) => {
  await boot(page);
  const rows = Array.from({ length: 30 }, (_, i) => ({ time: `10:${String(i).padStart(2, "0")}`, date: "2026-12-10", kind: "invoice", type: "Sale", ref: `INV-${100 + i}`, party: "Walk-in customer", inAmt: 1000, outAmt: 0, book: "gst", docId: `d${i}` }));
  await page.route("**/teams/t1/reports/day-book*", (r) => r.fulfill({ json: { rows, totalIn: 30000, totalOut: 0 } }));
  await page.route("**/teams/t1/sales/docs/d0", (r) => r.fulfill({ status: 404, json: { message: "x" } }));
  await page.goto("/app/day-book");
  await expect(page.getByText("Showing 1 to 25 of 30")).toBeVisible();
  await expect(page.getByRole("link", { name: "INV-100" })).toHaveAttribute("href", "/app/invoices/d0");
  await shot(page, info, "day book paged");
  await page.getByRole("button", { name: "Next page" }).click();
  await expect(page.getByText("Showing 26 to 30 of 30")).toBeVisible();
  await page.getByRole("cell", { name: "Walk-in customer" }).first().click();
  await expect(page).toHaveURL(/\/app\/invoices\/d(2[5-9])$/);
  await clean(page);
});

test("new invoice on a phone starts with customer and date; the rest is behind More details", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phone layout only");
  await boot(page);
  await page.route("**/teams/t1/sales/party-context*", (r) => r.fulfill({ json: null }));
  await page.goto("/app/invoices/new");
  await expect(page.getByLabel("Customer", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Payment terms")).toBeHidden();
  await shot(page, info, "invoice phone collapsed");
  await page.getByRole("button", { name: /More details/ }).click();
  await expect(page.getByLabel("Payment terms")).toBeVisible();
});
