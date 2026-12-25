import { expect, test } from "@playwright/test";
import { boot, clean } from "./ext-helpers";
import { shot } from "./report";

const base = { connected: true, displayNumber: "+1 555 000 111", verifiedName: "Test Textiles", sentThisMonth: 40, receivedThisMonth: 12, webhook: null, recent: [] };
const health = (o: object = {}) => ({ connected: true, quality: "GREEN", tier: "TIER_1K", tierLabel: "1,000 customers a day", perDay: 1000, error: null, stats: { sent: 220, delivered: 200, read: 150, failed: 3, received: 40 }, failures: [], ...o });
const usage = { perMinute: 20, dailyCap: 250, tierPerDay: 1000, effectiveCap: 250, sentLastMinute: 3, customersToday: 41, quality: "GREEN" };
const at = new Date().toISOString();
const rows = [
  { id: "m1", at, peer: "919876543210", partyName: "Mehta Fabrics", kind: "template", templateName: "invoice", body: "Hello Mehta", status: "sent", error: "", errorCode: "" },
  { id: "m2", at, peer: "919811122233", partyName: null, kind: "template", templateName: "payment_reminder", body: "Hi", status: "failed", error: "That number is not on WhatsApp, or cannot receive this message.", errorCode: "131026" },
];

test("W7 overview: tools, quality, Meta-friendly sending limits that can be changed", async ({ page }, info) => {
  await boot(page);
  let saved = "";
  await page.route("**/teams/t1/whatsapp/status", (r) => r.fulfill({ json: base }));
  await page.route("**/teams/t1/whatsapp/health", (r) => r.fulfill({ json: health() }));
  await page.route("**/teams/t1/whatsapp/usage", (r) => r.fulfill({ json: usage }));
  await page.route("**/teams/t1/whatsapp/limits", (r) => { saved = r.request().postData() ?? ""; return r.fulfill({ json: { ...usage, perMinute: 10, effectiveCap: 100, dailyCap: 100 } }); });
  await page.goto("/app/whatsapp/connection");
  await expect(page.getByRole("heading", { name: "Number and limits" })).toBeVisible();
  await test.step("quality and Meta's daily limit show", async () => {
    await expect(page.getByText("Good", { exact: true })).toBeVisible();
    await expect(page.getByText("Meta allows 1,000 customers a day")).toBeVisible();
    await expect(page.getByText("41 / 250")).toBeVisible();
    await expect(page.getByText("3 / 20")).toBeVisible();
  });
  await test.step("limits can be changed", async () => {
    await page.getByLabel("Messages a minute").fill("10");
    await page.getByLabel(/Customers a day/).fill("100");
    await page.getByRole("button", { name: "Save limits" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Limits saved." })).toBeVisible();
    expect(JSON.parse(saved)).toEqual({ perMinute: 10, dailyCap: 100 });
  });
  await shot(page, info, "overview limits");
  await clean(page);
});

test("W7 message log: customer, template, time and the reason a send failed; filters narrow it", async ({ page }, info) => {
  await boot(page);
  const urls: string[] = [];
  await page.route("**/teams/t1/whatsapp/messages?*", (r) => { const u = r.request().url(); urls.push(u); const failedOnly = u.includes("status=failed"); return r.fulfill({ json: { rows: failedOnly ? [rows[1]] : rows, total: failedOnly ? 1 : 2, failed: 1, templates: ["invoice", "payment_reminder"] } }); });
  await page.goto("/app/whatsapp/log"); // the old address opens Messages
  await expect(page).toHaveURL(/\/app\/whatsapp\/messages$/);
  await expect(page.getByRole("heading", { name: "Messages", exact: true })).toBeVisible();
  await expect(page.getByRole("cell", { name: /Mehta Fabrics/ })).toBeVisible();
  await expect(page.getByRole("cell", { name: /Unknown number/ })).toBeVisible();
  await expect(page.getByText("That number is not on WhatsApp")).toBeVisible();
  await expect(page.getByText("Meta code 131026")).toBeVisible();
  await page.getByRole("tab", { name: "Failed" }).click();
  await expect.poll(() => urls.at(-1)).toContain("status=failed");
  await expect(page.getByRole("cell", { name: /Mehta Fabrics/ })).toHaveCount(0);
  await shot(page, info, "message log");
  await clean(page);
});

test("W7 overview: not connected shows the connect button", async ({ page }) => {
  await boot(page);
  await page.route("**/teams/t1/whatsapp/status", (r) => r.fulfill({ json: { ...base, connected: false } }));
  await page.goto("/app/whatsapp/connection");
  await expect(page.getByText("Not connected", { exact: true })).toBeVisible();
  const link = page.getByRole("link", { name: "Connect WhatsApp" }), more = page.getByRole("button", { name: "More actions" });
  await expect(link.or(more).first()).toBeVisible();
  if (await more.isVisible()) await more.click(); // on a phone it is in the More menu
  await expect(page.getByRole("link", { name: "Connect WhatsApp" }).or(page.getByRole("menuitem", { name: "Connect WhatsApp" })).first()).toHaveAttribute("href", "/app/settings/whatsapp");
  await clean(page);
});

test("W7 every WhatsApp page has the same menu, so you can go back and across in one tap", async ({ page }, info) => {
  await boot(page);
  await page.route("**/teams/t1/whatsapp/status", (r) => r.fulfill({ json: base }));
  await page.route("**/teams/t1/whatsapp/health", (r) => r.fulfill({ json: health() }));
  await page.route("**/teams/t1/whatsapp/usage", (r) => r.fulfill({ json: usage }));
  await page.route("**/teams/t1/whatsapp/templates", (r) => r.fulfill({ json: [] }));
  await page.route("**/teams/t1/whatsapp/messages?*", (r) => r.fulfill({ json: { rows: [], total: 0, failed: 0, templates: [] } }));
  await page.goto("/app/whatsapp/templates");
  // On a computer the places are in the side menu (once only); on a phone that menu is closed, so a strip shows them.
  const nav = page.getByRole("navigation", { name: info.project.name === "phone" ? "WhatsApp sections" : "Menu" });
  await expect(page.getByRole("navigation", { name: "WhatsApp sections" })).toBeVisible({ visible: info.project.name === "phone" });
  await expect(nav.getByRole("link", { name: "Templates" })).toHaveAttribute("aria-current", "page");
  await nav.getByRole("link", { name: "Number and limits" }).click();
  await expect(page).toHaveURL(/\/app\/whatsapp\/connection$/);
  await expect(page.getByRole("heading", { name: "Number and limits" })).toBeVisible();
  await nav.getByRole("link", { name: "Messages", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Messages", exact: true })).toBeVisible();
  await nav.getByRole("link", { name: "Templates" }).click();
  await expect(page.getByRole("heading", { name: "Templates" })).toBeVisible();
  await clean(page);
});

test("owner flips the cash book (CH) with a quiet shortcut and a code: no menu item, nothing says cash, a wrong code changes nothing", async ({ page }) => {
  await boot(page);
  const puts: Record<string, unknown>[] = [];
  let hasCode = false;
  await page.route("**/teams", (r) => r.fulfill({ json: [{ id: "t1", name: "Asha Textiles", role: "owner", ch: true, chManager: true }] }));
  await page.route("**/teams/t1/books", (r) => {
    if (r.request().method() === "GET") return r.fulfill({ json: { chEnabled: true, hasCode } });
    const b = r.request().postDataJSON(); puts.push(b);
    if (hasCode && b.code !== "4321") return r.fulfill({ json: { chEnabled: true, hasCode, error: "Wrong code." } });
    hasCode = true; return r.fulfill({ json: { chEnabled: false, hasCode } });
  });
  await page.goto("/app");
  await page.getByRole("button", { name: /account menu/ }).click();
  await expect(page.getByRole("menuitem", { name: /cash|CH/i })).toHaveCount(0);
  await page.keyboard.press("Escape");
  // first time: make a code
  await page.keyboard.press("Control+Alt+h");
  const d = page.getByRole("dialog", { name: "Set a code" });
  await d.getByLabel("New code").fill("4321");
  await d.getByLabel("Type it again").fill("4320");
  await d.getByRole("button", { name: "OK" }).click();
  await expect(d.getByText("The two codes do not match.")).toBeVisible();
  await d.getByLabel("Type it again").fill("4321");
  await d.getByRole("button", { name: "OK" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
  expect(puts[0]).toMatchObject({ chEnabled: false, newCode: "4321" });
  // next time: the code is asked, a wrong one is refused
  await page.keyboard.press("Control+Alt+h");
  const e = page.getByRole("dialog", { name: "Enter code" });
  await e.getByLabel("Code").fill("0000");
  await e.getByRole("button", { name: "OK" }).click();
  await expect(e.getByText("Wrong code.")).toBeVisible();
  await e.getByLabel("Code").fill("4321");
  await e.getByRole("button", { name: "OK" }).click();
  await expect(e).toBeHidden();
  expect(puts.at(-1)).toMatchObject({ code: "4321" });
});

test("with the cash book off, Settings does not list Books (CH)", async ({ page }) => {
  await boot(page);
  await page.goto("/app/settings");
  await expect(page).toHaveURL(/\/app\/settings\/company$/, { timeout: 20000 });
  await expect(page.getByRole("link", { name: /Books/ })).toHaveCount(0);
  await expect(page.locator("option", { hasText: /Books/ })).toHaveCount(0);
});
