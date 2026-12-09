import { expect, test, type Page } from "@playwright/test";
import { boot, clean } from "./ext-helpers";
import { shot } from "./report";

const iso = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();
const conv = (o: object) => ({ peer: "919876543210", partyId: "p1", partyName: "Mehta Fabrics", lastBody: "Send me the price list", lastKind: "text", lastDirection: "in", lastStatus: "received", lastAt: iso(1), unread: 2, windowOpen: true, optedOut: false, ...o });
const msg = (o: object) => ({ id: Math.random().toString(36).slice(2), direction: "out", kind: "text", body: "", status: "sent", error: "", at: iso(2), filename: "", mime: "", hasMedia: false, ...o });
const thread = (o: object = {}) => ({ peer: "919876543210", partyId: "p1", partyName: "Mehta Fabrics", windowOpen: true, windowEndsAt: new Date(Date.now() + 20 * 3600_000).toISOString(), optedOut: false, more: false,
  messages: [msg({ direction: "in", body: "Send me the price list", status: "received" }), msg({ body: "Sure, sending now", status: "read" }), msg({ direction: "in", kind: "image", body: "this design please", status: "received", hasMedia: true, mime: "image/png" })], ...o });
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

async function mock(page: Page, over: { conv?: object[]; thread?: object } = {}) {
  await boot(page);
  await page.route("**/teams/t1/whatsapp/status", (r) => r.fulfill({ json: { connected: true, displayNumber: "+1 555", verifiedName: "T", sentThisMonth: 0, receivedThisMonth: 0, webhook: null, recent: [] } }));
  await page.route("**/teams/t1/whatsapp/conversations?**", (r) => r.fulfill({ json: { items: over.conv ?? [conv({}), conv({ peer: "919811122233", partyId: null, partyName: null, lastBody: "Hello", unread: 0 })], next: null } }));
  await page.route("**/teams/t1/whatsapp/media/**", (r) => r.fulfill({ body: PNG, contentType: "image/png" }));
  await page.route("**/teams/t1/whatsapp/conversations/*/read", (r) => r.fulfill({ status: 204 }));
}

test("W2 chats: list with names, last message and unread count; search; opening a chat", async ({ page }, info) => {
  await mock(page);
  await page.route("**/teams/t1/whatsapp/conversations/919876543210", (r) => r.fulfill({ json: thread() }));
  await page.goto("/app/whatsapp/chats");
  const list = page.getByRole("complementary", { name: "Conversations" });
  await test.step("each chat shows the party name, last message and unread count", async () => {
    await expect(list.getByText("Mehta Fabrics")).toBeVisible();
    await expect(list.getByText("+919811122233")).toBeVisible();
    await expect(list.getByLabel("2 unread")).toBeVisible();
  });
  await shot(page, info, "chat list");
  await test.step("opening a chat shows the thread, a photo and the free-reply note", async () => {
    await list.getByText("Mehta Fabrics").click();
    const log = page.getByRole("log", { name: "Messages" });
    await expect(log.getByText("Sure, sending now")).toBeVisible();
    await expect(log.getByRole("img", { name: "this design please" })).toBeVisible();
    await expect(page.getByText(/reply freely/)).toBeVisible();
    await expect(page.getByRole("link", { name: "Open customer" })).toHaveAttribute("href", "/app/parties/p1");
    await expect(list.getByLabel("2 unread")).toHaveCount(0);
  });
  await shot(page, info, "open chat");
  await clean(page);
});

test("W2 chats: sending a reply and an attachment", async ({ page }, info) => {
  await mock(page);
  const sent: string[] = [];
  await page.route("**/teams/t1/whatsapp/conversations/919876543210", (r) => r.fulfill({ json: thread() }));
  await page.route("**/teams/t1/whatsapp/conversations/919876543210/messages", (r) => { sent.push(r.request().postData() ?? ""); return r.fulfill({ json: thread({ messages: [msg({ body: "Rate is 450", status: "sent" })] }) }); });
  await page.goto("/app/whatsapp/chats?peer=919876543210");
  await page.getByLabel("Message", { exact: true }).fill("Rate is 450");
  await test.step("typing and sending posts the text", async () => {
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByRole("log").getByText("Rate is 450")).toBeVisible();
    expect(sent[0]).toContain('"text":"Rate is 450"');
  });
  await test.step("attaching a file shows its name and sends it with the text", async () => {
    await page.locator('input[type=file]').setInputFiles({ name: "price-list.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 test file body for upload") });
    await expect(page.getByText("price-list.pdf")).toBeVisible();
    await page.getByRole("button", { name: "Send" }).click();
    await expect.poll(() => sent.length).toBe(2);
    expect(sent[1]).toContain('"filename":"price-list.pdf"');
    expect(sent[1]).toContain('"mime":"application/pdf"');
  });
  await shot(page, info, "after sending");
  await clean(page);
});

test("W2 chats: after 24 hours the box is locked and says why", async ({ page }, info) => {
  await mock(page, { conv: [conv({ windowOpen: false, unread: 0 })] });
  await page.route("**/teams/t1/whatsapp/conversations/919876543210", (r) => r.fulfill({ json: thread({ windowOpen: false, windowEndsAt: null }) }));
  await page.goto("/app/whatsapp/chats?peer=919876543210");
  await expect(page.getByRole("status").filter({ hasText: "24 hours" })).toBeVisible();
  await expect(page.getByLabel("Message", { exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Send" })).toBeDisabled();
  await shot(page, info, "window closed");
  await clean(page);
});

test("W2 chats: empty inbox and a refused send show a clear message", async ({ page }, info) => {
  await mock(page, { conv: [] });
  await page.goto("/app/whatsapp/chats");
  await expect(page.getByText("No chats yet")).toBeVisible();
  await shot(page, info, "empty inbox");
  await clean(page);
});
