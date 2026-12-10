import { expect, test, type Page } from "@playwright/test";
import { boot, clean } from "./ext-helpers";
import { shot } from "./report";

const T = (o: object) => ({ id: Math.random().toString(36).slice(2), name: "invoice_ready", language: "en", category: "UTILITY", headerText: "", body: "Hello {{1}}, invoice {{2}} is ready.", footer: "", examples: ["Mehta", "INV-1"], status: "draft", rejectReason: "", updatedAt: new Date().toISOString(), ...o });
async function mock(page: Page, list: () => object[]) {
  await boot(page);
  await page.route("**/teams/t1/whatsapp/status", (r) => r.fulfill({ json: { connected: true, displayNumber: "+1", verifiedName: "T", sentThisMonth: 0, receivedThisMonth: 0, webhook: null, recent: [] } }));
  await page.route("**/teams/t1/whatsapp/templates", (r) => r.request().method() === "GET" ? r.fulfill({ json: list() }) : r.fallback());
}

test("W3 templates: list with statuses, starters, and sending a draft to Meta", async ({ page }, info) => {
  let rows: object[] = [T({ status: "approved", name: "payment_received", body: "Hello {{1}}, we got Rs {{2}}.", examples: ["Mehta", "5,000"] }), T({ status: "draft" }), T({ status: "rejected", name: "bad_one", rejectReason: "Variable at the end of the message" })];
  await mock(page, () => rows);
  await page.route("**/teams/t1/whatsapp/templates/*/submit", (r) => { rows = rows.map((x) => (x as { status: string }).status === "draft" ? { ...x, status: "pending" } : x); return r.fulfill({ json: rows[1] }); });
  await page.route("**/teams/t1/whatsapp/templates/sync", (r) => { rows = rows.map((x) => (x as { status: string }).status === "pending" ? { ...x, status: "approved" } : x); return r.fulfill({ json: { templates: rows, found: rows.length, added: 0, usable: 1 } }); });
  await page.goto("/app/whatsapp/templates");
  const ul = page.getByRole("list", { name: "Templates" });
  await test.step("each template shows its status; a rejection shows Meta's reason", async () => {
    await expect(ul.getByText("Approved")).toBeVisible();
    await expect(ul.getByText("Draft")).toBeVisible();
    await expect(ul.getByText("Variable at the end of the message")).toBeVisible();
    await expect(ul.getByLabel("Preview").first()).toContainText("Hello Mehta");
  });
  await shot(page, info, "template list");
  await test.step("a starter that is not yet made is offered, one already made is not", async () => {
    await expect(page.getByText("Start from an example")).toBeVisible();
    await expect(page.getByRole("listitem").filter({ hasText: "Payment received" })).toHaveCount(0);
    await expect(page.getByRole("listitem").filter({ hasText: "Festival offer" })).toHaveCount(1);
  });
  await test.step("Send to Meta moves it to Waiting for Meta; Check status brings Approved", async () => {
    await ul.getByRole("button", { name: "Send to Meta" }).first().click();
    await expect(page.getByText(/Sent to Meta/)).toBeVisible();
    await expect(ul.getByText("Waiting for Meta")).toBeVisible();
    await page.getByRole("button", { name: "Import from Meta" }).click();
    await expect(ul.getByText("Waiting for Meta")).toHaveCount(0);
  });
  await clean(page);
});

test("W3 templates: create from a starter, live preview, variable rules", async ({ page }, info) => {
  let saved = "";
  await mock(page, () => []);
  await page.route("**/teams/t1/whatsapp/templates", (r) => { if (r.request().method() === "POST") { saved = r.request().postData() ?? ""; return r.fulfill({ json: T({}) }); } return r.fulfill({ json: [] }); });
  await page.goto("/app/whatsapp/templates");
  await page.getByRole("listitem").filter({ hasText: "Payment reminder" }).getByRole("button", { name: "Use" }).click();
  await test.step("the starter fills the form and the preview shows the example values", async () => {
    await expect(page.getByLabel("Preview")).toContainText("Hello Mehta, a friendly reminder: Rs 12,500 is due on 15 Dec");
    await expect(page.getByLabel("Example for variable 3")).toHaveValue("15 Dec");
  });
  await test.step("typing an example updates the preview live", async () => {
    await page.getByLabel("Example for variable 1").fill("Shah");
    await expect(page.getByLabel("Preview")).toContainText("Hello Shah");
  });
  await shot(page, info, "template form");
  await test.step("saving posts the template as a draft", async () => {
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByText(/saved as a draft/)).toBeVisible();
    expect(saved).toContain('"name":"payment_reminder"');
    expect(saved).toContain('"Shah"');
  });
  await clean(page);
});

test("W3 chats: after 24 hours an approved template can be sent with its variables", async ({ page }, info) => {
  const sentBodies: string[] = [];
  await mock(page, () => [T({ id: "tp1", status: "approved", name: "invoice_ready" }), T({ id: "tp2", status: "draft", name: "not_ready" })]);
  const conv = { peer: "919876543210", partyId: "p1", partyName: "Mehta", lastBody: "old", lastKind: "text", lastDirection: "in", lastStatus: "received", lastAt: new Date(Date.now() - 30 * 3600_000).toISOString(), unread: 0, windowOpen: false, optedOut: false };
  const th = { peer: "919876543210", partyId: "p1", partyName: "Mehta", windowOpen: false, windowEndsAt: null, optedOut: false, more: false, messages: [] };
  await page.route("**/teams/t1/whatsapp/conversations?**", (r) => r.fulfill({ json: { items: [conv], next: null } }));
  await page.route("**/teams/t1/whatsapp/conversations/919876543210", (r) => r.fulfill({ json: th }));
  await page.route("**/teams/t1/whatsapp/conversations/*/read", (r) => r.fulfill({ status: 204 }));
  await page.route("**/teams/t1/whatsapp/conversations/919876543210/template", (r) => { sentBodies.push(r.request().postData() ?? ""); return r.fulfill({ json: { ...th, messages: [{ id: "m1", direction: "out", kind: "template", body: "Hello Mehta, invoice INV-9 is ready.", status: "sent", error: "", at: new Date().toISOString(), filename: "", mime: "", hasMedia: false }] } }); });
  await page.goto("/app/whatsapp/chats?peer=919876543210");
  const sel = page.getByLabel("Send a template");
  await test.step("only approved templates are offered", async () => {
    await expect(sel.locator("option")).toHaveText(["Choose a template…", "invoice_ready"]);
  });
  await test.step("choosing one fills the customer's name and shows the preview", async () => {
    await sel.selectOption({ label: "invoice_ready" });
    await expect(page.getByLabel("Value for variable 1")).toHaveValue("Mehta");
    await expect(page.getByRole("button", { name: "Send template" })).toBeDisabled();
  });
  await page.getByLabel("Value for variable 2").fill("INV-9");
  await shot(page, info, "send template");
  await test.step("sending posts the template id and values, and the message appears", async () => {
    await page.getByRole("button", { name: "Send template" }).click();
    await expect(page.getByRole("log").getByText("Hello Mehta, invoice INV-9 is ready.")).toBeVisible();
    expect(sentBodies[0]).toContain('"templateId":"tp1"');
    expect(sentBodies[0]).toContain('"vars":["Mehta","INV-9"]');
  });
  await clean(page);
});
