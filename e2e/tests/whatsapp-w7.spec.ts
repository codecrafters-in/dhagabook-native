import { expect, test } from "@playwright/test";
import { boot, clean } from "./ext-helpers";
import { shot } from "./report";

const base = { connected: true, displayNumber: "+1 555 000 111", verifiedName: "Test Textiles", sentThisMonth: 40, receivedThisMonth: 12, webhook: null, recent: [] };
const health = (o: object = {}) => ({ connected: true, quality: "GREEN", tier: "TIER_1K", tierLabel: "1,000 customers a day", perDay: 1000, error: null, stats: { sent: 220, delivered: 200, read: 150, failed: 3, received: 40 }, failures: [
  { id: "f1", peer: "919876543210", partyName: "Mehta Fabrics", kind: "text", body: "Your order is ready", error: "That number is not on WhatsApp, or cannot receive this message.", at: new Date().toISOString(), canResend: true },
  { id: "f2", peer: "919811122233", partyName: null, kind: "document", body: "PDF: INV-1", error: "WhatsApp refused the message: file too large", at: new Date().toISOString(), canResend: false }], ...o });

test("W7 overview: tools, number health, delivery numbers, failed list with Send again", async ({ page }, info) => {
  await boot(page);
  let h = health(), resent = "";
  await page.route("**/teams/t1/whatsapp/status", (r) => r.fulfill({ json: base }));
  await page.route("**/teams/t1/whatsapp/health", (r) => r.fulfill({ json: h }));
  await page.route("**/teams/t1/whatsapp/messages/*/resend", (r) => { resent = r.request().url(); h = health({ failures: [h.failures[1]] }); return r.fulfill({ json: {} }); });
  await page.goto("/app/whatsapp");
  await test.step("all five tools are one tap away", async () => {
    const nav = page.getByRole("list", { name: "WhatsApp tools" });
    for (const t of ["Chats", "Templates", "Broadcasts", "Share designs", "Automatic messages"]) await expect(nav.getByRole("link", { name: new RegExp(t) })).toBeVisible();
  });
  await test.step("number health shows quality, daily limit and 30-day numbers", async () => {
    const card = page;
    await expect(card.getByText("Good", { exact: true })).toBeVisible();
    await expect(card.getByText("1,000 customers a day")).toBeVisible();
    await expect(card.getByText("220 sent · 200 delivered · 150 read")).toBeVisible();
  });
  await shot(page, info, "overview health");
  const fl = page.getByRole("list", { name: "Failed messages" });
  await test.step("failed messages show why; text can be sent again, others link to the chat", async () => {
    await expect(fl.getByText("That number is not on WhatsApp")).toBeVisible();
    await expect(fl.getByRole("link", { name: "Open chat" })).toHaveAttribute("href", "/app/whatsapp/chats?peer=919811122233");
    await fl.getByRole("button", { name: "Send again" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Sent again." })).toBeVisible();
    expect(resent).toContain("/messages/f1/resend");
    await expect(fl.getByText("Mehta Fabrics")).toHaveCount(0);
  });
  await clean(page);
});

test("W7 overview: a low-quality number is called out, and a Meta error is explained", async ({ page }, info) => {
  await boot(page);
  await page.route("**/teams/t1/whatsapp/status", (r) => r.fulfill({ json: base }));
  await page.route("**/teams/t1/whatsapp/health", (r) => r.fulfill({ json: health({ quality: "RED", error: "The access token is wrong or has expired. Make a new permanent token and connect again.", failures: [] }) }));
  await page.goto("/app/whatsapp");
  await expect(page.getByRole("alert").filter({ hasText: "access token is wrong or has expired" })).toBeVisible();
  await expect(page.getByRole("alert").filter({ hasText: "blocked or reported" })).toBeVisible();
  await expect(page.getByText("Nothing failed in the last 30 days.")).toBeVisible();
  await shot(page, info, "health warnings");
  await clean(page);
});
