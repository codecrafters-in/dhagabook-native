import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TransferDetail } from "@dhagabook/shared";
import { bootApi, type TestApi } from "./testing/api";

// Batch B of the audit fixes: partial transfer receipts, bank ignore/undo, shop attendance link (phone first, expiry),
// and job work challans (Challan series number and extra items).
let api: TestApi;
let o: Awaited<ReturnType<TestApi["newOwner"]>>;
const call = <R = any>(method: string, path: string, body?: unknown) => api.call<R>(method, `/teams/${o.teamId}${path}`, { token: o.token, body }); // eslint-disable-line @typescript-eslint/no-explicit-any
let main: string, second: string, cloth: string, vendor: string;

beforeAll(async () => {
  api = await bootApi();
  o = await api.newOwner("s1b");
  const sizes = (await call("GET", "/masters/sizes")).body as { id: string }[];
  main = (await call("GET", "/masters/godowns")).body[0].id;
  second = (await call("POST", "/masters/godowns", { name: "Godown 2" })).body.id;
  cloth = (await call("POST", "/products", { designNo: "S1B-1", name: "Silk", cost: 100, alertBelow: 1, sizeIds: [sizes[0]!.id] })).body.variants[0].id;
  vendor = (await call("POST", "/parties", { name: "Printer", kinds: ["vendor"], phone: "9100000022" })).body.id;
  await call("POST", "/stock/adjust", { godownId: main, lines: [{ variantId: cloth, qty: 10 }] });
});
afterAll(async () => { await api.app.close(); });

describe("transfers that arrive in parts (stock-014)", () => {
  it("receives part, then cancels only what is still on the way; stock adds up in both godowns", async () => {
    await call("POST", "/stock/transfer", { fromGodownId: main, toGodownId: second, note: "", inTransit: true, lines: [{ variantId: cloth, qty: 6 }] });
    const row = (await call<{ docId: string; number: string; status: string }[]>("GET", "/stock/transfers?status=transit")).body[0]!;
    const docId = row.docId;

    const fresh = (await call<TransferDetail>("GET", `/stock/transfers/${docId}`)).body;
    expect(fresh.lines).toEqual([expect.objectContaining({ variantId: cloth, sent: 6, received: 0, due: 6 })]);

    const part = await call<TransferDetail>("POST", `/stock/transfers/${docId}/receive`, { lines: [{ variantId: cloth, qty: 4 }] });
    expect(part.status).toBe(200);
    expect(part.body).toMatchObject({ status: "transit" });
    expect(part.body.lines[0]).toMatchObject({ received: 4, due: 2 });

    const over = await call("POST", `/stock/transfers/${docId}/receive`, { lines: [{ variantId: cloth, qty: 3 }] });
    expect(over.status).toBe(400);

    const cancelled = await call<TransferDetail>("POST", `/stock/transfers/${docId}/cancel`, {});
    expect(cancelled.body.status).toBe("cancelled");

    // 10 in main, 6 sent: 4 left there; 2 that never left the sender come back. Second godown keeps the 4 that arrived.
    const levels = (await call<{ items: { variantId: string; qty: number }[] }>("GET", `/stock/levels?godownId=${main}&limit=200`)).body;
    expect(levels.items.find((i) => i.variantId === cloth)!.qty).toBe(6);
    const there = (await call<{ items: { variantId: string; qty: number }[] }>("GET", `/stock/levels?godownId=${second}&limit=200`)).body;
    expect(there.items.find((i) => i.variantId === cloth)!.qty).toBe(4);
  });
});

describe("bank statement lines: ignore, restore and undo a match (mnc-029)", () => {
  it("ignores a line, restores it, matches it to an expense and undoes the match", async () => {
    const accounts = (await call<{ id: string; name: string }[]>("POST", "/accounts", { name: "Current account", kind: "bank", book: "gst", openingAmount: 0 })).body;
    const accountId = accounts.find((a) => a.name === "Current account")!.id;
    await call("POST", "/bank-entries/import", { accountId, rows: [{ date: "2026-12-01", text: "BANK CHARGES", amount: -250 }, { date: "2026-12-02", text: "TEST DEPOSIT", amount: 1 }] });
    const open = (await call<{ id: string; text: string }[]>("GET", "/bank-entries?status=open")).body;
    const charge = open.find((e) => e.text === "BANK CHARGES")!, test = open.find((e) => e.text === "TEST DEPOSIT")!;

    await call("POST", `/bank-entries/${test.id}/ignore`, { ignored: true });
    expect((await call<{ id: string }[]>("GET", "/bank-entries?status=ignored")).body.map((e) => e.id)).toContain(test.id);
    expect((await call<{ id: string }[]>("GET", "/bank-entries?status=open")).body.map((e) => e.id)).not.toContain(test.id);
    await call("POST", `/bank-entries/${test.id}/ignore`, { ignored: false });

    await call("POST", `/bank-entries/${charge.id}/match`, { to: "expense", category: "Bank charges" });
    const matched = (await call<{ id: string; matchRef: string }[]>("GET", "/bank-entries?status=matched")).body.find((e) => e.id === charge.id);
    expect(matched).toMatchObject({ matchRef: "Bank charges" });
    // A matched line cannot be ignored until its match is undone.
    expect((await call("POST", `/bank-entries/${charge.id}/ignore`, { ignored: true })).status).toBe(409);

    await call("POST", `/bank-entries/${charge.id}/unmatch`, {});
    expect((await call<{ id: string }[]>("GET", "/bank-entries?status=open")).body.map((e) => e.id)).toContain(charge.id);
    expect((await call<{ id: string }[]>("GET", "/bank-entries?status=matched")).body.map((e) => e.id)).not.toContain(charge.id);
  });
});

describe("shop attendance link: phone first, the staff list is never shown, links can end (prod-035)", () => {
  it("the public page shows no names; a phone finds one person; the link can be set to end", async () => {
    await call("POST", "/employees", { name: "Ravi Test", phone: "+91 98765 00001", basic: 9000 });
    const link = (await call<{ key: string }>("POST", "/punch-link", { days: 7 })).body;
    const info = (await call<{ key: string; expiresAt: string | null }>("GET", "/punch-link")).body;
    expect(info.key).toBe(link.key);
    expect(info.expiresAt).not.toBeNull();

    const page = (await api.call<Record<string, unknown>>("GET", `/public/punch/${link.key}`, {})).body;
    expect(page).toEqual({ team: expect.any(String) });
    expect(page).not.toHaveProperty("employees");

    const found = await api.call<{ id: string; name: string }>("POST", `/public/punch/${link.key}/find`, { body: { phone: "9876500001" } });
    expect(found.status).toBe(200);
    expect(found.body).toMatchObject({ name: "Ravi Test" });
    const nobody = await api.call("POST", `/public/punch/${link.key}/find`, { body: { phone: "9000000000" } });
    expect(nobody.status).toBe(400);

    await call("POST", "/punch-link", {});
    expect((await call<{ expiresAt: string | null }>("GET", "/punch-link")).body.expiresAt).toBeNull();
  });
});

describe("job work challan: Challan series number and more items (prod-008)", () => {
  it("numbers the challan from the Challan series and prints the extra items", async () => {
    const jw = (await call<{ id: string }>("POST", "/job-works", { partyId: vendor, workType: "Printing", sentM: 10, receivedM: 0, extraItems: [{ item: "Buttons", hsn: "9606", qty: 12, unit: "pcs", rate: 3 }] })).body;
    const row = (await call<{ id: string; challanNo: string; extraItems: { item: string; qty: number; rate: number }[] }[]>("GET", "/job-works")).body.find((j) => j.id === jw.id)!;
    expect(row.challanNo).toMatch(/^CH-\d{4}$/);
    expect(row.extraItems).toEqual([expect.objectContaining({ item: "Buttons", qty: 12, rate: 3 })]);
  });
});
