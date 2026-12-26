import { expect, test } from "@playwright/test";
import { boot, clean } from "./ext-helpers";
import { shot } from "./report";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const prod = (i: number, o: object = {}) => ({ id: `00000000-0000-4000-8000-0000000000${String(i).padStart(2, "0")}`, designNo: `AK-${100 + i}`, name: `Anarkali ${i}`, categoryId: null, categoryName: null, mrp: 1500 + i, priceWholesale: 1100 + i, unitName: "pc", unitCode: "pc", stock: 10, colourCount: 3, widthCount: 4, lowColour: null, lowCount: 0, archived: false, variantCount: 12, imageId: `i${i}`, imageUrl: `http://localhost:4000/img/${i}/large`, thumbUrl: `http://localhost:4000/img/${i}/thumb`, lqip: "", createdAt: new Date().toISOString(), ...o });

async function mock(page: import("@playwright/test").Page, n = 12) {
  await boot(page);
  await page.route("http://localhost:4000/img/**", (r) => r.fulfill({ body: PNG, contentType: "image/png", headers: { "access-control-allow-origin": "*" } }));
  await page.route("**/teams/t1/products?**", (r) => r.fulfill({ json: { items: Array.from({ length: n }, (_, i) => prod(i + 1)), nextCursor: null, total: n } }));
  await page.route("**/teams/t1/parties/search?**", (r) => r.fulfill({ json: [{ id: "p1", name: "Mehta Fabrics", kinds: ["customer"], phone: "98765 43210", city: "Surat", gstin: "", archived: false }, { id: "p2", name: "No Phone Traders", kinds: ["customer"], phone: "", city: "", gstin: "", archived: false }] }));
}
const thread = { peer: "919876543210", partyId: "p1", partyName: "Mehta Fabrics", windowOpen: true, windowEndsAt: null, optedOut: false, more: false, messages: [] };

test("W5 share designs: pick up to 10, caption preview, send photos with price", async ({ page }, info) => {
  await mock(page);
  const bodies: string[] = [];
  await page.route("**/teams/t1/whatsapp/conversations/*/share", (r) => { bodies.push(r.request().postData() ?? ""); return r.fulfill({ json: { ...thread, sent: 2 } }); });
  await page.goto("/app/whatsapp/share");
  const grid = page.getByRole("list", { name: "Designs" });
  await test.step("designs show a photo, number, name and price", async () => { await expect(grid.getByRole("button")).toHaveCount(12); await expect(grid.getByText("AK-101")).toBeVisible(); await expect(grid.getByText("₹1,101", { exact: true })).toBeVisible(); });
  await test.step("sending with no customer or no design says what is missing", async () => {
    await page.getByRole("button", { name: /Send .*photo/ }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Choose the customer first" })).toBeVisible();
  });
  await test.step("pick two designs and a customer", async () => {
    await grid.getByRole("button", { name: /AK-101/ }).click();
    await grid.getByRole("button", { name: /AK-102/ }).click();
    await expect(page.getByText("2 of 10 picked")).toBeVisible();
    await page.getByLabel("Customer").fill("Meh");
    await page.getByRole("option", { name: /Mehta Fabrics/ }).click();
    await expect(page.getByText("Sending to +919876543210")).toBeVisible();
  });
  await test.step("the caption preview shows design, price, colours and sizes; note goes on the first photo", async () => {
    await page.getByLabel(/Message on the first photo/).fill("New designs for you");
    const prev = page.getByLabel("Caption preview");
    await expect(prev).toContainText("New designs for you");
    await expect(prev).toContainText("AK-101 Anarkali 1");
    await expect(prev).toContainText("Rs 1,101 per pc");
    await expect(prev).toContainText("3 colours, 4 sizes");
  });
  await shot(page, info, "picked designs");
  await test.step("choosing MRP changes the price in the caption", async () => {
    await page.getByLabel("Retail (MRP)").check();
    await expect(page.getByLabel("Caption preview")).toContainText("Rs 1,501");
    await page.getByLabel("Sale price").check();
  });
  await test.step("sending posts one item per design with its caption", async () => {
    await page.getByRole("button", { name: "Send 2 photos" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "2 designs sent." })).toBeVisible();
    const b = JSON.parse(bodies[0]!);
    expect(b.items).toHaveLength(2);
    expect(b.items[0].caption).toContain("New designs for you");
    expect(b.items[1].caption).not.toContain("New designs for you");
  });
  await clean(page);
});

test("W5 share designs: at most 10, customer without a phone, and the 24-hour message", async ({ page }, info) => {
  await mock(page);
  await page.route("**/teams/t1/whatsapp/conversations/*/share", (r) => r.fulfill({ json: { ...thread, sent: 0, error: "This customer has not messaged you in the last 24 hours, so WhatsApp only allows an approved template. Send a template first." } }));
  await page.goto("/app/whatsapp/share?peer=919876543210");
  const grid = page.getByRole("list", { name: "Designs" });
  await test.step("the 11th design cannot be picked", async () => {
    for (let i = 1; i <= 10; i++) await grid.getByRole("button", { name: new RegExp(`AK-${100 + i}\\b`) }).click();
    await expect(page.getByText("10 of 10 picked")).toBeVisible();
    await expect(grid.getByRole("button", { name: /AK-111/ })).toBeDisabled();
  });
  await test.step("a customer without a phone number is explained", async () => {
    await page.getByLabel("Customer").fill("No");
    await page.getByRole("option", { name: /No Phone Traders/ }).click();
    await expect(page.getByRole("alert").filter({ hasText: "has no phone number" })).toBeVisible();
  });
  await test.step("when the 24-hour window is closed the reason and a link to the chat show", async () => {
    await page.goto("/app/whatsapp/share?peer=919876543210");
    await grid.getByRole("button", { name: /AK-101/ }).click();
    await page.getByRole("button", { name: "Send 1 photo" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "24 hours" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Open chat" })).toBeVisible();
  });
  await shot(page, info, "window closed");
  await clean(page);
});

test("W5 share designs: catalogue PDF is built in the browser and sent as a document", async ({ page }, info) => {
  await mock(page, 3);
  const bodies: string[] = [];
  await page.route("**/teams/t1/whatsapp/conversations/*/messages", (r) => { bodies.push(r.request().postData() ?? ""); return r.fulfill({ json: thread }); });
  await page.goto("/app/whatsapp/share?peer=919876543210");
  await page.getByRole("list", { name: "Designs" }).getByRole("button", { name: /AK-101/ }).click();
  await page.getByRole("list", { name: "Designs" }).getByRole("button", { name: /AK-102/ }).click();
  await page.getByRole("button", { name: "Send catalogue PDF" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Catalogue PDF sent." })).toBeVisible();
  const b = JSON.parse(bodies[0]!);
  expect(b.file).toMatchObject({ filename: "catalogue.pdf", mime: "application/pdf" });
  expect(Buffer.from(b.file.base64, "base64").subarray(0, 5).toString()).toBe("%PDF-");
  await shot(page, info, "pdf sent");
  await clean(page);
});
