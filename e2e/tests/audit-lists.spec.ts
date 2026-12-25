import { expect, test } from "@playwright/test";
import { boot, clean } from "./ext-helpers";
import { shot } from "./report";

test("follow-ups: each overdue customer has Call, WhatsApp reminder and Log call, and the name opens the customer", async ({ page }, info) => {
  await boot(page);
  let made = "";
  await page.route("**/teams/t1/followups", (r) => (r.request().method() === "POST" ? (made = r.request().postData() ?? "", r.fulfill({ json: { id: "f9" } })) : r.fulfill({ json: [] })));
  await page.route("**/teams/t1/followups/f9", (r) => r.fulfill({ json: { id: "f9" } }));
  await page.route("**/teams/t1/reports/ageing*", (r) => new URL(r.request().url()).searchParams.get("book") === "ch" ? r.fulfill({ status: 403, json: { message: "No access" } }) : r.fulfill({ json: [{ partyId: "p1", name: "Mehta Fabrics", notDue: 0, d1_30: 0, d31_60: 30000, d61_90: 0, d90: 0, total: 30000 }] }));
  await page.route("**/teams/t1/parties?*", (r) => r.fulfill({ json: { items: [{ id: "p1", name: "Mehta Fabrics", kinds: ["customer"], phone: "98765 43210", city: "Surat", gstin: "", archived: false }], nextCursor: null } }));
  await page.goto("/app/followups");
  await expect(page.getByRole("link", { name: "Mehta Fabrics", exact: true })).toHaveAttribute("href", "/app/parties/p1");
  await expect(page.getByRole("link", { name: "Call Mehta Fabrics" })).toHaveAttribute("href", "tel:98765 43210");
  const wa = page.getByRole("link", { name: "WhatsApp reminder to Mehta Fabrics" });
  await expect(wa).toHaveAttribute("href", /wa\.me\/919876543210\?text=.*30%2C000/);
  await shot(page, info, "follow-ups actions");
  if (info.project.name === "phone") { // each customer is a compact card, not a table row, and nothing is cut off
    const over = page.locator('td[data-label="Overdue"]').first();
    await expect(over).toBeVisible();
    await expect(over).toHaveText("₹30,000");
    expect(await over.evaluate((e) => getComputedStyle(e).display)).not.toBe("table-cell");
    const row = page.getByRole("row", { name: /Mehta Fabrics/ }), width = page.viewportSize()!.width;
    expect(await row.evaluate((e) => getComputedStyle(e).display)).not.toBe("table-row");
    for (const b of [await over.boundingBox(), await row.boundingBox()]) { expect(b!.x).toBeGreaterThanOrEqual(0); expect(b!.x + b!.width).toBeLessThanOrEqual(width); }
  }
  await clean(page);
  await page.evaluate(() => { document.querySelectorAll("a[target=_blank]").forEach((a) => a.removeAttribute("target")); });
  await page.route("https://wa.me/**", (r) => r.fulfill({ body: "ok" }));
  await wa.click();
  await expect.poll(() => made).toContain("Opened WhatsApp to remind them (not confirmed as sent)");
});

test("day book: rows open their receipt, the entry number is a link, and a long day is paged (a phone lists it all as cards)", async ({ page }, info) => {
  await boot(page);
  const rows = Array.from({ length: 30 }, (_, i) => ({ time: `10:${String(i).padStart(2, "0")}`, date: "2026-12-10", kind: "receipt", type: "Receipt", ref: `RC-${100 + i}`, party: "Walk-in customer", account: "Cash in hand", accountId: "a1", inAmt: 1000, outAmt: 0, book: "gst", docId: `d${i}` }));
  await page.route("**/teams/t1/reports/day-book*", (r) => r.fulfill({ json: { rows, totalIn: 30000, totalOut: 0 } }));
  await page.route("**/teams/t1/payments/d*", (r) => r.fulfill({ status: 404, json: { message: "No such receipt" } }));
  await page.goto("/app/day-book");
  const link = page.getByRole("link", { name: "RC-100" }).filter({ visible: true });
  await expect(link).toHaveAttribute("href", "/app/payments/d0");
  await shot(page, info, "day book paged");
  if (info.project.name === "phone") {
    const cards = page.locator(".db-cards > div");
    await expect(cards).toHaveCount(30);
    await expect(cards.nth(29)).toContainText("RC-129");
    const layout = await cards.first().evaluate((e) => getComputedStyle(e).display);
    await cards.nth(29).getByText("Walk-in customer").click();
    await expect(page).toHaveURL(/\/app\/payments\/d29$/);
    await expect(page.getByText("No such receipt")).toBeVisible();
    await clean(page);
    expect(layout).toBe("flex"); // the entry on the left, its amount beside it on the right
    return;
  }
  await expect(page.getByText("Showing 1 to 25 of 30")).toBeVisible();
  await page.getByRole("button", { name: "Next page" }).click();
  await expect(page.getByText("Showing 26 to 30 of 30")).toBeVisible();
  await page.getByRole("cell", { name: "Walk-in customer" }).first().click();
  await expect(page).toHaveURL(/\/app\/payments\/d(2[5-9])$/);
  await expect(page.getByText("No such receipt")).toBeVisible();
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
