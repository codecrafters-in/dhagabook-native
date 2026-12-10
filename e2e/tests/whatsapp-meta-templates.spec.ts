import { expect, test } from "@playwright/test";
import { boot, clean } from "./ext-helpers";

const T = (o: object) => ({ id: Math.random().toString(36).slice(2), name: "x", language: "en", category: "UTILITY", headerText: "", body: "Hello {{1}}", footer: "", examples: ["Mehta"], headerFormat: "NONE", buttons: [], unsupported: "", status: "approved", rejectReason: "", updatedAt: "2026-12-10T10:00:00Z", ...o });

test("templates made in Meta: PDF and buttons shown, tabs filter, a PDF template is sent with its file and button value", async ({ page }) => {
  await boot(page);
  const inv = T({ id: "inv1", name: "invoice", body: "Hello {{1}}, invoice {{2}} is attached.", examples: ["Deco", "INV/1"], headerFormat: "DOCUMENT", footer: "Reply stop to unsubscribe", buttons: [{ type: "URL", text: "Pay now", url: "https://pay.example.com/{{1}}" }] });
  const rows = [inv, T({ name: "event_reminder", body: "See you", headerFormat: "LOCATION", unsupported: "Uses location header, which cannot be sent from here yet." }), T({ name: "waiting_one", status: "pending" })];
  await page.route("**/teams/t1/whatsapp/status", (r) => r.fulfill({ json: { connected: true, displayNumber: "+1", verifiedName: "T", sentThisMonth: 0, receivedThisMonth: 0, webhook: null, recent: [] } }));
  await page.route("**/teams/t1/whatsapp/templates", (r) => r.fulfill({ json: rows }));
  let sent: { vars?: string[]; buttonVars?: string[]; file?: { filename: string; mime: string } } = {};
  await page.route("**/teams/t1/whatsapp/conversations/919876543210/template", (r) => { sent = JSON.parse(r.request().postData() ?? "{}"); return r.fulfill({ json: { peer: "919876543210", messages: [] } }); });
  await page.goto("/app/whatsapp/templates");
  const card = page.getByRole("listitem").filter({ hasText: "invoice_ready" }).or(page.getByRole("listitem").filter({ has: page.getByText("invoice", { exact: true }) })).first();
  await expect(card.getByText("PDF attached")).toBeVisible();
  await expect(card.getByText("Button: Pay now")).toBeVisible();
  await expect(page.getByText("Uses location header")).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: "event_reminder" }).getByRole("button", { name: "Send", exact: true })).toHaveCount(0); // cannot be sent from here
  await page.getByRole("tab", { name: /Waiting/ }).click();
  await expect(page.getByText("waiting_one")).toBeVisible();
  await expect(page.getByText("event_reminder")).toHaveCount(0);
  await page.getByRole("tab", { name: /All/ }).click();
  await clean(page);
  await card.getByRole("button", { name: "Send", exact: true }).click();
  const panel = page.getByRole("group", { name: "Send invoice" });
  const go = panel.getByRole("button", { name: "Send now" });
  await panel.getByLabel("Send to (WhatsApp number)").fill("98765 43210");
  await expect(go).toBeDisabled();                                                          // the PDF is needed
  await panel.getByLabel(/PDF to attach/).setInputFiles({ name: "INV-1.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 x") });
  await panel.getByLabel(/Button "Pay now"/).fill("abc123");
  await clean(page);
  await go.click();
  await expect.poll(() => sent.file?.filename).toBe("INV-1.pdf");
  expect(sent.buttonVars).toEqual(["abc123"]);
  expect(sent.vars).toEqual(["Deco", "INV/1"]);
});
