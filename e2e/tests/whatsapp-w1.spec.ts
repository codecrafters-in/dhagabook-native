import { expect, test } from "@playwright/test";
import { boot, clean } from "./ext-helpers";
import { shot } from "./report";

const PREF = { number: "", sendOnConfirm: false, remindBefore: false, remindBeforeDays: 3, remindOverdue: false, overdueEveryDays: 7, thankAfterPayment: false };
const base = { connected: true, displayNumber: "+1 555 000 111", verifiedName: "Test Textiles", sentThisMonth: 4, receivedThisMonth: 2 };
const hook = (secured: boolean) => ({ path: "/whatsapp/webhook/t1", verifyToken: "verify-token-for-tests", secured, wabaId: "123456789012" });
const row = (o: object) => ({ id: Math.random().toString(36).slice(2), to: "", peer: "919876543210", direction: "out", kind: "text", body: "", status: "sent", error: "", at: "2026-12-09T10:00:00Z", partyName: null, ...o });

test("W1 settings: the webhook address and verify token to paste into Meta, with copy buttons", async ({ page }, info) => {
  await boot(page);
  await page.route("**/teams/t1/prefs/whatsapp", (r) => r.fulfill({ json: PREF }));
  await page.route("**/teams/t1/whatsapp/status", (r) => r.fulfill({ json: { ...base, webhook: hook(true), recent: [] } }));
  await page.goto("/app/settings/whatsapp");
  const box = page.getByRole("group", { name: "Webhook for Meta" });
  await test.step("the Callback URL and Verify token are shown", async () => {
    await expect(box.getByText("Receive replies and delivery ticks")).toBeVisible();
    await expect(box.locator("code").first()).toContainText("/whatsapp/webhook/t1");
    await expect(box.locator("code").nth(1)).toHaveText("verify-token-for-tests");
  });
  await test.step("the app secret is confirmed as saved", async () => { await expect(box.getByText("App secret saved")).toBeVisible(); });
  await test.step("Copy gives feedback", async () => {
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => undefined);
    await box.getByRole("button", { name: "Copy" }).first().click();
    await expect(box.getByRole("button", { name: "Copied" })).toBeVisible();
  });
  await shot(page, info, "settings webhook box");
  await clean(page);
});

test("W1 settings: without the app secret a warning shows, and saving the secret fixes it", async ({ page }, info) => {
  await boot(page);
  let secured = false, sent = "";
  await page.route("**/teams/t1/prefs/whatsapp", (r) => r.fulfill({ json: PREF }));
  await page.route("**/teams/t1/whatsapp/status", (r) => r.fulfill({ json: { ...base, webhook: hook(secured), recent: [] } }));
  await page.route("**/teams/t1/whatsapp/secret", (r) => { sent = r.request().postData() ?? ""; secured = true; return r.fulfill({ json: { ...base, webhook: hook(true), recent: [] } }); });
  await page.goto("/app/settings/whatsapp");
  const warn = page.getByText(/app secret is not saved/);
  await expect(warn).toBeVisible();
  const save = page.getByRole("button", { name: "Save app secret" });
  await expect(save).toBeDisabled();
  await shot(page, info, "secret missing");
  await page.getByLabel("App secret", { exact: true }).fill("not-a-real-app-secret");
  await save.click();
  await expect.poll(() => sent).toContain('"appSecret":"not-a-real-app-secret"');
  await expect(page.getByText("App secret saved. Incoming events")).toBeVisible();
  await expect(warn).toHaveCount(0);
  await shot(page, info, "secret saved");
});

test("W1 connect form asks for the Business Account ID and app secret, and sends them", async ({ page }, info) => {
  await boot(page);
  let body = "";
  await page.route("**/teams/t1/prefs/whatsapp", (r) => r.fulfill({ json: PREF }));
  await page.route("**/teams/t1/whatsapp/status", (r) => r.fulfill({ json: { connected: false, displayNumber: "", verifiedName: "", sentThisMonth: 0, receivedThisMonth: 0, webhook: null, recent: [] } }));
  await page.route("**/teams/t1/whatsapp/connection", (r) => { body = r.request().postData() ?? ""; return r.fulfill({ json: { ...base, webhook: hook(true), recent: [] } }); });
  await page.goto("/app/settings/whatsapp");
  await page.getByLabel("Phone number ID").fill("555000111");
  await page.getByLabel("Access token").fill("EAAtesttoken0123456789abcdef");
  await page.getByLabel(/Business Account ID/).fill("123456789012");
  await page.getByLabel(/App secret/).fill("not-a-real-app-secret");
  await shot(page, info, "connect form");
  await page.getByRole("button", { name: "Connect WhatsApp" }).click();
  await expect.poll(() => body).toContain('"wabaId":"123456789012"');
  expect(body).toContain('"appSecret":"not-a-real-app-secret"');
  await expect(page.getByRole("group", { name: "Webhook for Meta" })).toBeVisible();
});

test("W1 messages page: customer replies, ticks (sent, delivered, read, failed) and the party's name", async ({ page }, info) => {
  await boot(page);
  const recent = [
    row({ direction: "in", kind: "text", body: "Send me the price list", status: "received", partyName: "Mehta Fabrics" }),
    row({ kind: "document", body: "INV-0451", status: "read", partyName: "Mehta Fabrics" }),
    row({ kind: "text", body: "Your order is ready", status: "delivered", peer: "919811122233" }),
    row({ kind: "text", body: "Hello", status: "sent", peer: "919000000001" }),
    row({ kind: "text", body: "Offer", status: "failed", peer: "919000000002", error: "That number is not on WhatsApp, or cannot receive this message." }),
    row({ direction: "in", kind: "image", body: "this design please", status: "received", peer: "919811122233" }),
  ];
  await page.route("**/teams/t1/whatsapp/status", (r) => r.fulfill({ json: { ...base, webhook: hook(true), recent } }));
  await page.goto("/app/whatsapp");
  await expect(page.getByRole("heading", { name: "WhatsApp" })).toBeVisible();
  await test.step("a customer's reply shows with an arrow and the linked party's name", async () => {
    await expect(page.getByRole("list", { name: "Recent messages" }).getByText("Mehta Fabrics").first()).toBeVisible();
    await expect(page.getByText("← Send me the price list")).toBeVisible();
    await expect(page.getByText("← Photo: this design please")).toBeVisible();
  });
  await test.step("each sent message shows its tick", async () => {
    await expect(page.getByLabel("Read")).toBeVisible();
    await expect(page.getByLabel("Delivered")).toBeVisible();
    await expect(page.getByLabel("Sent", { exact: true })).toBeVisible();
    await expect(page.getByRole("list", { name: "Recent messages" }).getByText("Failed", { exact: true })).toBeVisible();
    await expect(page.getByText("That number is not on WhatsApp").first()).toBeVisible();
  });
  await test.step("the tiles count what was sent and received", async () => {
    await expect(page.getByText("2 received")).toBeVisible();
  });
  await test.step("nothing scrolls sideways", async () => { await clean(page); });
  await shot(page, info, "messages list");
});
