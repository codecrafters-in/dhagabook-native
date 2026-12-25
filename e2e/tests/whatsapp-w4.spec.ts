import { expect, test } from "@playwright/test";
import { boot, clean } from "./ext-helpers";
import { shot } from "./report";

const tpl = (id: string, name: string) => ({ id, name, language: "en", category: "UTILITY", headerText: "", body: "Hello {{1}}, bill {{2}} for {{3}}", footer: "", examples: ["A", "B", "C"], status: "approved", rejectReason: "", updatedAt: new Date().toISOString() });
const q = (o: object) => ({ id: Math.random().toString(36).slice(2), event: "invoice_confirmed", partyName: "Mehta Fabrics", peer: "919876543210", status: "sent", attempts: 1, error: "", at: new Date().toISOString(), ...o });

test("W4 automatic messages: rules, switching on, validation, run now and the queue", async ({ page }, info) => {
  await boot(page);
  let rules = [{ event: "invoice_confirmed", enabled: false, templateId: null, days: 2 }, { event: "payment_received", enabled: false, templateId: null, days: 2 }, { event: "due_soon", enabled: false, templateId: null, days: 2 }, { event: "overdue", enabled: false, templateId: null, days: 7 }];
  let queue = [q({}), q({ event: "overdue", partyName: "Shah & Co", status: "failed", error: "That number is not on WhatsApp, or cannot receive this message." }), q({ event: "due_soon", partyName: "Patel", status: "skipped", error: "No phone number on the customer" })];
  const puts: string[] = [];
  await page.route("**/teams/t1/whatsapp/templates", (r) => r.fulfill({ json: [tpl("t-inv", "invoice_ready"), tpl("t-pay", "payment_reminder"), { ...tpl("t-one", "one_blank"), body: "Hello {{1}}" }] }));
  await page.route("**/teams/t1/whatsapp/automation", (r) => r.fulfill({ json: { rules, queue, counts: { queued: 0, sent: 1, failed: 1, skipped: 1 } } }));
  await page.route("**/teams/t1/whatsapp/automation/*", (r) => {
    const m = r.request().method(), url = r.request().url();
    if (m === "PUT") {
      const body = JSON.parse(r.request().postData() ?? "{}"), ev = url.split("/").pop()!;
      puts.push(`${ev} ${r.request().postData()}`);
      if (body.enabled && !body.templateId) return r.fulfill({ status: 409, json: { message: "Choose an approved template first." } });
      rules = rules.map((x) => (x.event === ev ? { ...x, ...body } : x));
      return r.fulfill({ json: rules.find((x) => x.event === ev) });
    }
    if (url.endsWith("/run")) { queue = [q({ event: "payment_received", partyName: "New Customer" }), ...queue]; return r.fulfill({ json: { queued: 1, sent: 1, failed: 0, skipped: 0 } }); }
    return r.fulfill({ status: 204 });
  });
  await page.goto("/app/whatsapp/automation");
  const list = page.getByRole("list", { name: "Rules" });
  await test.step("four rules are shown with what each variable means", async () => {
    await expect(list.getByText("Invoice confirmed")).toBeVisible();
    await expect(list.getByText("Payment overdue")).toBeVisible();
    await expect(list.getByText(/\{\{1\}\} Customer name, \{\{2\}\} Invoice number, \{\{3\}\} Invoice amount/)).toBeVisible();
  });
  await shot(page, info, "rules");
  await test.step("switching on without a template is refused with a clear message", async () => {
    await page.getByLabel("Invoice confirmed on").click({ force: true });
    await expect(page.getByRole("alert").filter({ hasText: "Choose an approved template first." })).toBeVisible();
    await expect(page.getByLabel("Invoice confirmed on")).not.toBeChecked();
  });
  await test.step("choose a template, save, then switch on", async () => {
    const card = list.getByRole("listitem").filter({ hasText: "Invoice confirmed" });
    await expect(card.getByRole("option")).toHaveText(["Choose an approved template…", "invoice_ready", "payment_reminder"]); // only templates with the right number of blanks
    await card.getByRole("combobox").selectOption({ label: "invoice_ready" });
    await card.getByRole("button", { name: "Save" }).click();
    await expect.poll(() => puts.at(-1)).toContain('"templateId":"t-inv"');
    await expect(page.getByLabel("Invoice confirmed on")).toBeEnabled(); // it is locked while the save runs
    await page.getByLabel("Invoice confirmed on").click({ force: true });
    await expect(page.getByLabel("Invoice confirmed on")).toBeChecked();
    expect(puts.at(-1)).toContain('"enabled":true');
    expect(puts.at(-1)).toContain('"templateId":"t-inv"');
  });
  await test.step("the reminder days can be changed", async () => {
    const card = list.getByRole("listitem").filter({ hasText: "Payment overdue" });
    await card.getByLabel("days between reminders").fill("5");
    await card.getByRole("combobox").selectOption({ label: "payment_reminder" });
    await card.getByRole("button", { name: "Save" }).click();
    await expect.poll(() => puts.at(-1)).toContain('"days":5');
  });
  await test.step("Run now reports what happened and the queue shows the result of each message", async () => {
    let asked = "";
    page.once("dialog", (d) => { asked = d.message(); void d.accept(); });
    await page.getByRole("button", { name: "Run now" }).click();
    await expect(page.getByRole("status").filter({ hasText: "1 new, 1 sent, 0 failed" })).toBeVisible();
    expect(asked).toContain("Send waiting messages to customers now?");
    const qq = page.getByRole("list", { name: "Queue" });
    await expect(qq.getByText("New Customer")).toBeVisible();
    await expect(qq.getByText("That number is not on WhatsApp")).toBeVisible();
    await expect(qq.getByText("No phone number on the customer")).toBeVisible();
    await expect(qq.getByRole("button", { name: "Try again" })).toBeVisible();
  });
  await shot(page, info, "queue");
  await clean(page);
});

test("W4 automatic messages: with no approved template the page explains what to do", async ({ page }, info) => {
  await boot(page);
  await page.route("**/teams/t1/whatsapp/templates", (r) => r.fulfill({ json: [] }));
  await page.route("**/teams/t1/whatsapp/automation", (r) => r.fulfill({ json: { rules: [{ event: "invoice_confirmed", enabled: false, templateId: null, days: 2 }], queue: [], counts: { queued: 0, sent: 0, failed: 0, skipped: 0 } } }));
  await page.goto("/app/whatsapp/automation");
  await expect(page.getByText("No approved template yet.")).toBeVisible();
  await expect(page.getByText("Nothing yet. Switch a rule on and press Run now.")).toBeVisible();
  await shot(page, info, "no template");
  await clean(page);
});
