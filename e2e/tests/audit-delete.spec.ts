import { expect, test } from "@playwright/test";
import { boot, clean } from "./ext-helpers";
import { shot } from "./report";

const row = (i: number) => ({ id: `q${i}`, name: `Raj Textiles ${i}`, kinds: ["customer"], phone: `98765432${i}`, city: "Surat", gstin: "24ABCDE1234F1Z5", archived: false, agentName: "Rakesh Bhai", creditDays: 30, owes: 0, owe: 0, lastBill: "2026-12-07", commissionRate: 2, commissionBasis: "payment", customers: 0, salesMonth: 0, commissionDue: 0 });
const sum = { count: 2, business: 2, retail: 0, owed: 0, owedParties: 0, overdue: 0, overdueParties: 0, dueWeek: 0, dueWeekBills: 0, commissionDue: 0, commissionAgents: 0, cities: ["Surat"] };
test("deleting a customer moves it to the Archive in one step, with nothing to clear first", async ({ page }, info) => {
  await boot(page);
  let removed = 0;
  await page.route("**/teams/t1/parties?*", (r) => r.fulfill({ json: { items: [row(1), row(2)], nextCursor: null } }));
  await page.route("**/teams/t1/parties/summary*", (r) => r.fulfill({ json: sum }));
  await page.route("**/teams/t1/parties/q1", (r) => { removed++; return r.fulfill({ status: 204, body: "" }); });
  await page.goto("/app/customers");
  await page.getByRole("row", { name: /Raj Textiles 1/ }).getByRole("button", { name: "Row actions" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  const dlg = page.getByRole("dialog", { name: "Delete Raj Textiles 1?" });
  await expect(dlg).toContainText("moves to the Archive");
  await expect(dlg).toContainText("Bills and balances stay in your books.");
  await shot(page, info, "delete customer");
  await clean(page);
  await dlg.getByRole("button", { name: "Delete" }).click();
  await expect.poll(() => removed).toBe(1);
});

test("several customers at once move to the Archive; one that fails is named with the reason", async ({ page }, info) => {
  await boot(page);
  const gone: string[] = [];
  await page.route("**/teams/t1/parties?*", (r) => r.fulfill({ json: { items: [row(1), row(2)], nextCursor: null } }));
  await page.route("**/teams/t1/parties/summary*", (r) => r.fulfill({ json: sum }));
  await page.route("**/teams/t1/parties/q1", (r) => r.fulfill({ status: 409, json: { message: "Commission is still due" } }));
  await page.route("**/teams/t1/parties/q2", (r) => { gone.push("q2"); return r.fulfill({ status: 204, body: "" }); });
  await page.goto("/app/customers");
  await page.getByRole("checkbox", { name: "Select all" }).check();
  await page.getByRole("status", { name: "Selected rows" }).getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Delete 2 selected" }).click();
  const dlg = page.getByRole("dialog", { name: /Delete 2 customers\?/ });
  await dlg.getByRole("button", { name: "Delete 2 customers" }).click();
  await expect(dlg.getByText("1 moved to the Archive, 1 could not be deleted:")).toBeVisible();
  await expect(dlg).toContainText("Commission is still due");
  await shot(page, info, "delete several customers");
  expect(gone).toEqual(["q2"]);
});

const arch = [
  { kind: "product", id: "p7", type: "Product", title: "Old Kurti", detail: "KP-7", at: "2026-12-20T10:00:00Z", by: "Asha", canRestore: true, canRemove: true },
  { kind: "party", id: "q1", type: "Customer", title: "Raj Textiles 1", detail: "Surat", at: "2026-12-20T10:00:00Z", by: "Asha", canRestore: true, canRemove: true },
];
test("the Archive lists what was deleted, brings it back, or removes it for good after a warning", async ({ page }) => {
  await boot(page);
  let left = [...arch]; const calls: string[] = [];
  await page.route("**/teams/t1/archive**", (r) => r.fulfill({ json: { items: left, kinds: left.map((a) => ({ kind: a.kind, type: a.type, n: 1 })) } }));
  await page.route("**/teams/t1/archive/**", (r) => { const u = new URL(r.request().url()).pathname; if (r.request().method() === "GET") return r.fallback(); calls.push(`${r.request().method()} ${u.split("/archive/")[1]}`); left = left.filter((a) => !u.includes(a.id)); return r.fulfill({ status: r.request().method() === "DELETE" ? 204 : 201, body: r.request().method() === "DELETE" ? "" : "{}" }); });
  await page.goto("/app/archive");
  await expect(page.getByText("Old Kurti")).toBeVisible();
  await clean(page);
  await page.getByRole("button", { name: /Restore/ }).first().click();
  await expect(page.getByRole("button", { name: "Restore Old Kurti" })).toHaveCount(0);
  await page.getByRole("button", { name: /Delete/ }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: /Delete/ }).click();
  await expect.poll(() => calls).toEqual(["POST product/p7/restore", "DELETE party/q1"]);
});

const docRow = (kind: "invoice" | "bill", id: string, n: string) => ({ id, kind, book: "gst", number: n, status: "confirmed", partyId: "p1", partyName: "Mehta Fabrics", date: "2026-12-07", total: 1000, pairId: null, paid: 0, outstanding: 1000, dueDate: "2026-12-30", validTill: null, agentName: null, fulfil: "to_pack", einv: "none", note: "", against: null, vendorBillNo: "", qty: 10 });

test("the Archived filter in a list: products come back from it, and bills are archived and restored there", async ({ page }, info) => {
  await boot(page);
  const calls: string[] = []; let kind = ""; let docs = [docRow("invoice", "d1", "INV-0001"), docRow("invoice", "d2", "INV-0002")]; const asked: (string | null)[] = [];
  const row = (k: string, id: string, title: string, canRemove: boolean) => ({ kind: k, id, type: k === "product" ? "Product" : "Bill", title, detail: "", at: "2026-12-20T10:00:00Z", by: "Asha", canRestore: true, canRemove });
  let put = [row("product", "p7", "Old Kurti", true)];
  await page.route("**/teams/t1/archive?*", (r) => { kind = new URL(r.request().url()).searchParams.get("kind") ?? ""; return r.fulfill({ json: { items: put, kinds: [] } }); });
  await page.route("**/teams/t1/archive/**", (r) => { calls.push(new URL(r.request().url()).pathname.split("/archive/")[1]!); put = []; return r.fulfill({ status: 204, body: "" }); });
  await page.route("**/teams/t1/sales/docs?*", (r) => { asked.push(new URL(r.request().url()).searchParams.get("archived")); return r.fulfill({ json: { items: docs, nextCursor: null } }); });
  await page.route("**/teams/t1/sales/summary*", (r) => r.fulfill({ json: { billed: 0, billedCount: 0, unpaid: 0, unpaidParties: 0, einvPending: 0, paid: 0, paidCount: 0, dueWeek: 0, dueWeekCount: 0, inputGst: 0 } }));
  await page.goto("/app/products");
  await page.getByRole("button", { name: "Archived" }).click();
  await expect(page.getByText("Old Kurti")).toBeVisible();
  expect(kind).toBe("product");
  await clean(page); await shot(page, info, "archived products");
  await page.getByRole("button", { name: "Restore Old Kurti" }).click();
  await expect(page.getByText("Old Kurti is back.")).toBeVisible();
  await expect.poll(() => calls).toEqual(["product/p7/restore"]);

  await page.goto("/app/invoices");
  await page.getByLabel("Select row").first().check();
  docs = docs.slice(1); put = [row("invoice", "d1", "INV-0001", false)];
  await page.getByRole("button", { name: "Archive 1" }).click();
  await expect(page.getByText("INV-0001")).toHaveCount(0);
  expect(calls[1]).toBe("invoice/d1"); expect(asked.every((x) => x === "0")).toBe(true);
  put = [row("invoice", "d1", "INV-0001", false)];
  await page.getByRole("button", { name: "Archived" }).click();
  await expect(page.getByText("INV-0001")).toBeVisible();
  expect(kind).toBe("invoice,sales_draft");
  await expect(page.getByText(/still count in your balances/)).toBeVisible();
  await expect(page.getByRole("button", { name: /Delete for good/ })).toHaveCount(0);
  await clean(page); await shot(page, info, "archived bills");
});

test("several bills at once: one reason; a bill with a receipt is undone together with it, the other is cancelled", async ({ page }) => {
  await boot(page);
  const cancelled: Record<string, unknown> = {};
  await page.route("**/teams/t1/sales/docs?*", (r) => r.fulfill({ json: { items: [docRow("invoice", "d1", "INV-0001"), docRow("invoice", "d2", "INV-0002")], nextCursor: null } }));
  await page.route("**/teams/t1/sales/summary*", (r) => r.fulfill({ json: { billed: 0, billedCount: 0, unpaid: 0, unpaidParties: 0, einvPending: 0, paid: 0, paidCount: 0, dueWeek: 0, dueWeekCount: 0, inputGst: 0 } }));
  const inv = (n: string, id: string) => ({ label: "Bill", number: n, href: `/app/invoices/${id}` });
  const plan = { items: [inv("INV-0001", "d1"), { label: "Receipt", number: "RC-0001", href: "/app/payments/pm1", detail: "₹1,000" }], released: [], blockers: [] };
  await page.route("**/teams/t1/sales/docs/d1/undo-check", (r) => r.fulfill({ json: plan }));
  await page.route("**/teams/t1/sales/docs/d2/undo-check", (r) => r.fulfill({ json: { ...plan, items: [inv("INV-0002", "d2")] } }));
  await page.route("**/teams/t1/sales/docs/d1/undo", (r) => { cancelled.d1 = r.request().postDataJSON(); return r.fulfill({ json: plan }); });
  await page.route("**/teams/t1/sales/docs/d2/cancel", (r) => { cancelled.d2 = r.request().postDataJSON(); return r.fulfill({ json: {} }); });
  await page.goto("/app/invoices");
  await expect(page.getByRole("checkbox", { name: "Select row" })).toHaveCount(2);
  for (const b of await page.getByRole("checkbox", { name: "Select row" }).all()) await b.check();
  await page.getByRole("button", { name: "Cancel 2 selected" }).click();
  const dlg = page.getByRole("dialog", { name: /Cancel 2 documents\?/ });
  await expect(dlg.getByText("2 can be deleted now.")).toBeVisible();
  await expect(dlg.getByText(/Receipts and other papers linked to a bill are cancelled with it/)).toBeVisible();
  const go = dlg.getByRole("button", { name: "Delete 2 documents" });
  await expect(go).toBeDisabled(); // a reason is needed first
  await dlg.getByLabel("Reason").fill("Duplicate entries");
  await go.click();
  await expect(dlg.getByText("2 deleted.")).toBeVisible();
  expect(cancelled).toEqual({ d1: { reason: "Duplicate entries", production: false }, d2: { reason: "Duplicate entries", production: false } });
});

test("several purchase bills at once: one reason, blocked ones are listed, the rest are cancelled", async ({ page }) => {
  await boot(page);
  const cancelled: Record<string, unknown> = {};
  await page.route("**/teams/t1/purchase/docs?*", (r) => r.fulfill({ json: { items: [docRow("bill", "d1", "BILL-0001"), docRow("bill", "d2", "BILL-0002")], nextCursor: null } }));
  await page.route("**/teams/t1/sales/summary*", (r) => r.fulfill({ json: { billed: 0, billedCount: 0, unpaid: 0, unpaidParties: 0, einvPending: 0, paid: 0, paidCount: 0, dueWeek: 0, dueWeekCount: 0, inputGst: 0 } }));
  await page.route("**/teams/t1/sales/docs/d1/delete-check", (r) => r.fulfill({ json: { blockers: [{ text: "Payment PY-0001 was recorded against this. Go there and cancel it first.", href: "/app/payments/pm1" }] } }));
  await page.route("**/teams/t1/sales/docs/d2/delete-check", (r) => r.fulfill({ json: { blockers: [] } }));
  for (const id of ["d1", "d2"]) await page.route(`**/teams/t1/sales/docs/${id}/cancel`, (r) => { cancelled[id] = r.request().postDataJSON(); return r.fulfill({ json: {} }); });
  await page.goto("/app/vendor-bills");
  await expect(page.getByRole("checkbox", { name: "Select row" })).toHaveCount(2);
  for (const b of await page.getByRole("checkbox", { name: "Select row" }).all()) await b.check();
  await page.getByRole("button", { name: "Cancel 2 selected" }).click();
  const dlg = page.getByRole("dialog", { name: /Cancel 2 documents\?/ });
  await expect(dlg.getByText("1 can be deleted now, 1 cannot yet.")).toBeVisible();
  await expect(dlg.getByText("Payment PY-0001")).toBeVisible();
  const go = dlg.getByRole("button", { name: "Delete 1 document" });
  await expect(go).toBeDisabled(); // a reason is needed first
  await dlg.getByLabel("Reason").fill("Duplicate entries");
  await go.click();
  await expect(dlg.getByText("1 deleted.")).toBeVisible();
  expect(cancelled).toEqual({ d2: { reason: "Duplicate entries", production: false } });
});

test("purchase order: cancel from the list opens the order with the blocker shown when goods were received", async ({ page }) => {
  await boot(page);
  const po = { id: "p1", number: "PO-0092", status: "part_received", partyId: "v1", partyName: "Navkar Mills", date: "2026-12-06", expectedDate: "2026-12-12", qty: 100, receivedQty: 40, total: 5000, godownId: null, billId: null, billNumber: null, note: "", cancelReason: "", subtotal: 5000, tax: 0, lines: [] };
  await page.route("**/teams/t1/purchase/orders?*", (r) => r.fulfill({ json: { items: [po], nextCursor: null } }));
  await page.route("**/teams/t1/purchase/orders/p1", (r) => r.fulfill({ json: po }));
  await page.route("**/teams/t1/purchase/orders/p1/delete-check", (r) => r.fulfill({ json: { blockers: [{ step: 2, text: "40 received into stock against this order. Reverse that stock under Stock first, then the order can be closed.", href: "/app/stock" }] } }));
  await page.route("**/teams/t1/masters/godowns", (r) => r.fulfill({ json: [] }));
  await page.route("**/teams/t1/settings/company", (r) => r.fulfill({ json: {} }));
  await page.goto("/app/purchase-orders");
  await page.getByRole("button", { name: "Row actions" }).first().click();
  await page.getByRole("menuitem", { name: "Cancel order" }).click();
  await expect(page).toHaveURL(/\/app\/purchase-orders\/p1\?cancel=1/);
  await expect(page.getByText("This cannot be cancelled yet. Do these first")).toBeVisible();
  await expect(page.getByText(/40 received into stock/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Cancel order" })).toBeDisabled();
});
