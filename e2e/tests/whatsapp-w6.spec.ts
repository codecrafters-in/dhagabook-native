import { expect, test } from "@playwright/test";
import { boot, clean } from "./ext-helpers";
import { shot } from "./report";

const tpl = (o: object = {}) => ({ id: "tp1", name: "new_arrivals", language: "en", category: "MARKETING", headerText: "New arrivals", body: "Hello {{1}}, new designs are in. {{2}}", footer: "", examples: ["A", "B"], status: "approved", rejectReason: "", updatedAt: new Date().toISOString(), ...o });
const BID = "00000000-0000-4000-8000-0000000000b1";
const counts = (o: object = {}) => ({ queued: 0, sent: 0, delivered: 0, read: 0, failed: 0, skipped: 0, ...o });
const detail = (o: object = {}) => ({ id: BID, name: "Diwali new arrivals", templateName: "new_arrivals", status: "draft", scheduledAt: null, createdAt: new Date().toISOString(), finishedAt: null, total: 120, counts: counts({ queued: 112, skipped: 8 }), items: [], moreItems: false, vars: [], audience: { kind: "customer", city: "" }, ...o });
const item = (name: string, status: string, error = "") => ({ id: name, partyName: name, peer: "919800000001", status, error });

test("W6 broadcast: build one for 120 customers, see the estimate, create the draft", async ({ page }, info) => {
  await boot(page);
  let created = "";
  await page.route("**/teams/t1/whatsapp/templates", (r) => r.fulfill({ json: [tpl(), tpl({ id: "tp2", name: "draft_one", status: "draft" })] }));
  await page.route("**/teams/t1/whatsapp/broadcasts/estimate?**", (r) => { const u = new URL(r.request().url()); return r.fulfill({ json: u.searchParams.get("city") === "Surat" ? { total: 40, sendable: 38, noPhone: 1, optedOut: 1, costRs: 32.68 } : { total: 120, sendable: 112, noPhone: 5, optedOut: 3, costRs: 96.32 } }); });
  await page.route("**/teams/t1/whatsapp/broadcasts", (r) => { if (r.request().method() === "POST") { created = r.request().postData() ?? ""; return r.fulfill({ json: detail() }); } return r.fulfill({ json: [] }); });
  await page.route(`**/teams/t1/whatsapp/broadcasts/${BID}?**`, (r) => r.fulfill({ json: detail() }));
  await page.goto("/app/whatsapp/broadcast/new");
  await test.step("only approved templates are offered", async () => { await expect(page.getByLabel("Template").locator("option")).toHaveText(["Choose an approved template…", "new_arrivals (marketing)"]); });
  await test.step("the audience shows how many will get it, who is left out, and a cost estimate", async () => {
    const est = page.getByRole("status").filter({ hasText: "will get it" });
    await expect(est).toContainText("112 will get it");
    await expect(est).toContainText("5 without a phone number");
    await expect(est).toContainText("3 opted out");
    await expect(est).toContainText("Rs 96.32");
    await page.getByLabel("City (optional)").fill("Surat");
    await expect(est).toContainText("38 will get it");
    await page.getByLabel("City (optional)").fill("");
    await expect(est).toContainText("112 will get it");
  });
  await test.step("choosing a template asks for its variables and previews the message", async () => {
    await page.getByLabel("Template").selectOption({ label: "new_arrivals (marketing)" });
    await page.getByLabel("Text for variable 2").fill("Visit us this week");
    await expect(page.getByLabel("Preview")).toContainText("Hello Customer name, new designs are in. Visit us this week");
  });
  await test.step("Review and send is disabled until it has a name", async () => {
    await expect(page.getByRole("button", { name: "Review and send" })).toBeDisabled();
    await page.getByLabel(/^Name/).fill("Diwali new arrivals");
    await expect(page.getByRole("button", { name: "Review and send" })).toBeEnabled();
  });
  await shot(page, info, "new broadcast");
  await page.getByRole("button", { name: "Review and send" }).click();
  await expect(page).toHaveURL(new RegExp(`/app/whatsapp/broadcast/${BID}`));
  expect(created).toContain('"templateId":"tp1"');
  expect(created).toContain('"source":"name"');
  await expect(page.getByRole("heading", { name: "Diwali new arrivals" })).toBeVisible();
  await clean(page);
});

test("W6 broadcast: sending shows progress, then the report with read, delivered and failed; resend failed", async ({ page }, info) => {
  await boot(page);
  let step = 0, resent = false;
  await page.route("**/teams/t1/whatsapp/broadcasts", (r) => r.fulfill({ json: [detail({ status: "done", counts: counts({ read: 60, delivered: 40, sent: 6, failed: 6, skipped: 8 }) })] }));
  const state = () => step === 0 ? detail() : step === 1 ? detail({ status: "sending", counts: counts({ sent: 25, queued: 87, skipped: 8 }) }) : detail({ status: "done", counts: counts({ read: 60, delivered: 40, sent: 6, failed: 6, skipped: 8 }), items: [item("Shah & Co", "failed", "That number is not on WhatsApp, or cannot receive this message."), item("Mehta Fabrics", "read"), item("Patel", "delivered"), item("No Phone Traders", "skipped", "No phone number on the customer")] });
  await page.route(`**/teams/t1/whatsapp/broadcasts/${BID}?**`, (r) => r.fulfill({ json: state() }));
  await page.route(`**/teams/t1/whatsapp/broadcasts/${BID}/send`, (r) => { step = 1; return r.fulfill({ json: state() }); });
  await page.route(`**/teams/t1/whatsapp/broadcasts/${BID}/continue`, (r) => { step = 2; return r.fulfill({ json: state() }); });
  await page.route(`**/teams/t1/whatsapp/broadcasts/${BID}/resend-failed`, (r) => { resent = true; return r.fulfill({ json: detail({ status: "sending", counts: counts({ queued: 6, read: 60, delivered: 40, sent: 6, skipped: 8 }) }) }); });
  await page.goto("/app/whatsapp/broadcast");
  await test.step("the list shows the finished broadcast with its bar and legend", async () => {
    const l = page.getByRole("list", { name: "Broadcasts" });
    await expect(l.getByText("Diwali new arrivals")).toBeVisible();
    await expect(l.getByRole("img", { name: /Read 60, Delivered 40/ })).toBeVisible();
  });
  await shot(page, info, "broadcast list");
  await page.goto(`/app/whatsapp/broadcast/${BID}`);
  await test.step("a draft can be sent now or scheduled", async () => {
    await expect(page.getByRole("button", { name: "Send to 112 now" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Schedule" })).toBeDisabled();
    await page.getByLabel("Send at").fill("2030-01-01T10:00");
    await expect(page.getByRole("button", { name: "Schedule" })).toBeEnabled();
  });
  await test.step("sending moves on batch by batch until done", async () => {
    await page.getByRole("button", { name: "Send to 112 now" }).click();
    await expect(page.getByText("Result")).toBeVisible({ timeout: 10000 });
  });
  await test.step("the report shows who read it, who did not get it and why", async () => {
    await page.getByRole("tab", { name: "All" }).click();
    const rec = page.getByRole("list", { name: "Recipients" });
    await expect(rec.getByText("Shah & Co")).toBeVisible();
    await expect(rec.getByText("That number is not on WhatsApp")).toBeVisible();
    await expect(rec.getByText("Read", { exact: true })).toBeVisible();
    await expect(rec.getByText("No phone number on the customer")).toBeVisible();
  });
  await shot(page, info, "broadcast report");
  await test.step("failed ones can be sent again", async () => {
    await page.getByRole("button", { name: "Resend 6 failed" }).click();
    await expect.poll(() => resent).toBe(true);
  });
  await clean(page);
});
