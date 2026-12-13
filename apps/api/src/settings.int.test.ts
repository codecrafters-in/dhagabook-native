import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "pg";
import { METHOD_METADATA, PATH_METADATA } from "@nestjs/common/constants";
import { ModulesContainer, Reflector } from "@nestjs/core";
import { RequestMethod } from "@nestjs/common";
import { can, ROLES, type Module, type Action } from "@dhagabook/shared";
import { CAN } from "./common/permissions";
import { CompanyService } from "./settings/company.service";
import { Db } from "./db/db.service";
import { bootApi, type TestApi } from "./testing/api";

let api: TestApi;
let owner: Awaited<ReturnType<TestApi["newOwner"]>>;
const members: Record<string, Awaited<ReturnType<TestApi["joinTeam"]>>> = {};
const T = () => `/teams/${owner.teamId}`;
type Item = { id: string; name: string };

beforeAll(async () => {
  api = await bootApi();
  owner = await api.newOwner("s2own");
  for (const r of ROLES.filter((x) => x !== "owner" && x !== "employee")) members[r] = await api.joinTeam(owner, `s2${r}`, r);
  // an employee cannot be invited: the owner gives an employee record a login instead
  const emp = await api.call("POST", `/teams/${owner.teamId}/employees`, { token: owner.token, body: { name: "Matrix Employee", basic: 1 } });
  const email = api.uniqueEmail("s2emp");
  await api.call("PUT", `/teams/${owner.teamId}/employees/${emp.body.id}/login`, { token: owner.token, body: { email, password: "employee-password-1" } });
  const li = await api.call("POST", "/auth/login", { body: { email, password: "employee-password-1" } });
  const sw = await api.call("POST", `/teams/${owner.teamId}/switch`, { token: li.body.accessToken });
  members.employee = { token: sw.body.accessToken } as (typeof members)[string];
});
afterAll(async () => { await api.app.close(); });

const list = async (kind: string, token = owner.token) => (await api.call<Item[]>("GET", `${T()}/masters/${kind}`, { token })).body;

describe("seed template (S2-AT-03, S2-TC-03)", () => {
  it("a new team gets exactly the lists shown in the design", async () => {
    const names = async (k: string) => (await list(k)).map((s) => s.name);
    expect(await names("sizes")).toEqual(["36 inch", "44 inch", "58 inch", "60 inch", "2.5 m", "Free size"]);
    expect(await names("categories")).toEqual(["Cotton", "Rayon", "Linen", "Silk", "Khadi", "Blended", "Readymade"]);
    expect(await names("units")).toEqual(["Meter", "Roll", "Piece", "Kilogram"]);
    expect(await names("taxes")).toEqual(["GST 0%", "GST 5%", "GST 12%", "GST 18%"]);
    expect(await names("terms")).toEqual(["Cash", "15 days", "30 days", "45 days", "After agent collection"]);
    expect(await names("godowns")).toEqual(["Main godown"]);   // one godown only: no made-up places for a new company
    const colours = (await api.call<{ name: string; hex: string }[]>("GET", `${T()}/masters/colours`, { token: owner.token })).body;
    expect(colours.map((c) => [c.name, c.hex])).toEqual([["Indigo", "#3B4A9E"], ["Sky blue", "#86AEDB"], ["Wine", "#8A2E4B"], ["Natural", "#DDD0B6"], ["Teal", "#2C7A6C"]]);
    const units = (await api.call<{ name: string; code: string; usedFor: string; convertsTo: string }[]>("GET", `${T()}/masters/units`, { token: owner.token })).body;
    expect(units[0]).toMatchObject({ code: "m", usedFor: "Fabric", convertsTo: "1 m" });
    const terms = (await api.call<{ name: string; days: number; earlyDiscountPct: number; earlyDiscountDays: number; onAgent: boolean }[]>("GET", `${T()}/masters/terms`, { token: owner.token })).body;
    expect(terms[2]).toMatchObject({ days: 30, earlyDiscountPct: 2, earlyDiscountDays: 10 });
    expect(terms[4]).toMatchObject({ onAgent: true });
    const gd = (await api.call<{ name: string; kind: string; city: string }[]>("GET", `${T()}/masters/godowns`, { token: owner.token })).body;
    expect(gd.map((g) => [g.kind, g.city])).toEqual([["godown", ""]]);
    const num = (await api.call<{ docType: string; book: string; preview: string; resetFy: boolean }[]>("GET", `${T()}/numbering`, { token: owner.token })).body;
    const gst = (t: string) => num.find((n) => n.docType === t && n.book === "gst");
    expect(["invoice", "challan", "order", "purchase_order", "credit_note", "receipt"].map((t) => gst(t)?.preview)).toEqual(["INV-0001", "CH-0001", "SO-0001", "PO-0001", "CN-0001", "RC-0001"]);
    expect([gst("invoice")?.resetFy, gst("order")?.resetFy]).toEqual([true, false]);
  });

  it("changing one team's lists never touches another team or the template", async () => {
    const other = await api.newOwner("s2other");
    const cotton = (await list("categories")).find((c) => c.name === "Cotton")!;
    expect((await api.call("DELETE", `${T()}/masters/categories/${cotton.id}`, { token: owner.token })).status).toBe(204);
    expect((await list("categories")).map((c) => c.name)).not.toContain("Cotton");
    expect((await api.call<Item[]>("GET", `/teams/${other.teamId}/masters/categories`, { token: other.token })).body.map((c) => c.name)).toContain("Cotton");
    const third = await api.newOwner("s2third"); // created after the change: still gets the full template
    expect((await api.call<Item[]>("GET", `/teams/${third.teamId}/masters/categories`, { token: third.token })).body).toHaveLength(7);
  });
});

describe("customise masters (S2-AT-04, S2-TC-04)", () => {
  it("add, rename, reorder, archive and delete a size; duplicate names are refused", async () => {
    const add = await api.call<Item>("POST", `${T()}/masters/sizes`, { token: owner.token, body: { name: "3XL" } });
    expect(add.status).toBe(201);
    expect((await api.call("POST", `${T()}/masters/sizes`, { token: owner.token, body: { name: "3xl" } })).status).toBe(409);
    const names = (await list("sizes")).map((x) => x.name);
    expect(names[names.length - 1]).toBe("3XL"); // new items go last
    expect((await api.call<Item>("PATCH", `${T()}/masters/sizes/${add.body.id}`, { token: owner.token, body: { name: "4XL", sort: 99 } })).body.name).toBe("4XL");
    await api.call("PATCH", `${T()}/masters/sizes/${add.body.id}`, { token: owner.token, body: { archived: true } });
    expect((await list("sizes")).some((s) => s.id === add.body.id)).toBe(false);
    expect((await api.call<Item[]>("GET", `${T()}/masters/sizes?archived=1`, { token: owner.token })).body.some((s) => s.id === add.body.id)).toBe(true);
    expect((await api.call("DELETE", `${T()}/masters/sizes/${add.body.id}`, { token: owner.token })).status).toBe(204);
  });

  it("delete is blocked only when something uses the value; archiving still works", async () => {
    const size = (await api.call<Item>("POST", `${T()}/masters/sizes`, { token: owner.token, body: { name: "UsedSize" } })).body;
    // A stand-in for the products table that arrives in S3: any table with a foreign key to sizes blocks the delete.
    const admin = new Client({ connectionString: process.env.TEST_OWNER_URL });
    await admin.connect();
    await admin.query("CREATE TABLE IF NOT EXISTS use_probe (team_id uuid NOT NULL, size_id uuid, FOREIGN KEY (team_id, size_id) REFERENCES sizes (team_id, id)); ALTER TABLE use_probe ENABLE ROW LEVEL SECURITY; ALTER TABLE use_probe FORCE ROW LEVEL SECURITY; DROP POLICY IF EXISTS t ON use_probe; CREATE POLICY t ON use_probe USING (team_id = app_tid()) WITH CHECK (team_id = app_tid()); GRANT ALL ON use_probe TO app_user");
    const used = new Client({ connectionString: process.env.TEST_USER_URL });
    await used.connect();
    await used.query("BEGIN"); await used.query("SELECT set_config('app.team_id', $1, true)", [owner.teamId]);
    await used.query("INSERT INTO use_probe VALUES ($1, $2)", [owner.teamId, size.id]); await used.query("COMMIT"); await used.end();
    const del = await api.call<{ message: string }>("DELETE", `${T()}/masters/sizes/${size.id}`, { token: owner.token });
    expect(del.status).toBe(409);
    expect(del.body.message).toMatch(/UsedSize.*use probe.*Archive/);
    expect((await api.call("PATCH", `${T()}/masters/sizes/${size.id}`, { token: owner.token, body: { archived: true } })).status).toBe(200);
    await admin.end();
  });

  it("a category with sub-categories cannot be deleted", async () => {
    const parent = (await api.call<Item>("POST", `${T()}/masters/categories`, { token: owner.token, body: { name: "Ethnic" } })).body;
    await api.call("POST", `${T()}/masters/categories`, { token: owner.token, body: { name: "Kurta", parentId: parent.id } });
    expect((await api.call("DELETE", `${T()}/masters/categories/${parent.id}`, { token: owner.token })).status).toBe(409);
  });

  it("validates input and unknown kinds", async () => {
    expect((await api.call("POST", `${T()}/masters/sizes`, { token: owner.token, body: { name: "" } })).status).toBe(400);
    expect((await api.call("POST", `${T()}/masters/taxes`, { token: owner.token, body: { name: "x", rate: 150 } })).status).toBe(400);
    expect((await api.call("GET", `${T()}/masters/nope`, { token: owner.token })).status).toBe(404);
  });
});

describe("permissions (S2-AT-01, S2-TC-01)", () => {
  it("staff cannot open settings but can read masters; salesperson cannot edit masters", async () => {
    expect((await api.call("GET", `${T()}/company`, { token: members.staff!.token })).status).toBe(403);
    expect((await api.call("GET", `${T()}/masters/sizes`, { token: members.staff!.token })).status).toBe(200);
    expect((await api.call("POST", `${T()}/masters/sizes`, { token: members.salesperson!.token, body: { name: "Nope" } })).status).toBe(403);
    expect((await api.call("GET", `${T()}/company`, { token: members.accountant!.token })).status).toBe(200);
    expect((await api.call("PUT", `${T()}/company`, { token: members.accountant!.token, body: {} })).status).toBe(403);
  });

  it("every route that declares a permission is allowed or refused exactly as the matrix says, for every role", async () => {
    const reflector = new Reflector();
    const routes: { method: string; path: string; module: Module; action: Action }[] = [];
    for (const mod of api.app.get(ModulesContainer).values()) for (const w of mod.controllers.values()) {
      const proto = w.metatype?.prototype as Record<string, unknown> | undefined;
      if (!proto || !w.metatype) continue;
      const base = (Reflect.getMetadata(PATH_METADATA, w.metatype) as string) ?? "";
      for (const n of Object.getOwnPropertyNames(proto)) {
        const h = proto[n];
        const need = typeof h === "function" ? reflector.get<{ module: Module; action: Action }>(CAN, h) : undefined;
        if (!need) continue;
        routes.push({ method: RequestMethod[Reflect.getMetadata(METHOD_METADATA, h as object) as number]!, path: `/${[base, Reflect.getMetadata(PATH_METADATA, h as object)].filter(Boolean).join("/")}`.replace(/\/+/g, "/"), ...need });
      }
    }
    expect(routes.length).toBeGreaterThanOrEqual(8);
    const sizeId = (await list("sizes"))[0]!.id;
    const wrong: string[] = [];
    for (const r of routes) {
      const url = r.path.replace(":tid", owner.teamId).replace(":id", owner.teamId).replace(":kind", "sizes").replace(":itemId", sizeId).replace(":userId", owner.userId).replace(":pid", owner.teamId).replace(":vid", owner.teamId).replace(":imageId", owner.teamId).replace(":plid", owner.teamId).replace(":partyId", owner.teamId).replace(":openingId", owner.teamId).replace(":accountId", owner.teamId);
      for (const role of ROLES.filter((x) => x !== "owner")) {
        const res = await api.call(r.method, url, { token: members[role]!.token, body: r.method === "GET" || r.method === "DELETE" ? undefined : { name: "Probe", rate: 1, days: 1 } });
        const allowed = can(role, r.module, r.action);
        const denied = res.status === 403;
        if (allowed === denied) wrong.push(`${role} ${r.method} ${r.path} -> ${res.status}, matrix says ${allowed ? "allowed" : "refused"}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it("only the owner changes roles and CH rights, and never the owner's own row", async () => {
    const s = members.staff!;
    expect((await api.call("PATCH", `${T()}/members/${s.userId}`, { token: members.manager!.token, body: { role: "manager" } })).status).toBe(403);
    expect((await api.call("PATCH", `${T()}/members/${owner.userId}`, { token: owner.token, body: { role: "staff" } })).status).toBe(403);
    const r = await api.call<{ role: string }>("PATCH", `${T()}/members/${s.userId}`, { token: owner.token, body: { role: "salesperson" } });
    expect(r.body.role).toBe("salesperson");
    await api.call("PATCH", `${T()}/members/${s.userId}`, { token: owner.token, body: { role: "staff" } });
  });
});

describe("CH rights (S2-AT-02, S2-TC-02, S2-UAT-02)", () => {
  it("CH routes answer 404 (not 403) without the right, work with CH access, and CH Manager implies access", async () => {
    const clerk = members.salesperson!;
    const ch = (t: string) => api.call<{ book: string }[]>("GET", `${T()}/ch/numbering`, { token: t });
    expect((await ch(owner.token)).body).toHaveLength(2);
    expect((await ch(clerk.token)).status).toBe(404);
    expect((await api.call<{ ch: boolean }>("GET", `${T()}`, { token: clerk.token })).body.ch).toBe(false);
    await api.call("PATCH", `${T()}/members/${clerk.userId}`, { token: owner.token, body: { chAccess: true } });
    expect((await ch(clerk.token)).body).toHaveLength(2);
    expect((await api.call<{ chManager: boolean }>("GET", `${T()}`, { token: clerk.token })).body.chManager).toBe(false);
    const acc = members.accountant!;
    const mgr = await api.call<{ chAccess: boolean; chManager: boolean }>("PATCH", `${T()}/members/${acc.userId}`, { token: owner.token, body: { chManager: true } });
    expect(mgr.body).toMatchObject({ chAccess: true, chManager: true });
    expect((await ch(acc.token)).status).toBe(200);
  });

  it("the database hides CH rows from a context without the CH flag, whatever the API does", async () => {
    const c = new Client({ connectionString: process.env.TEST_USER_URL });
    await c.connect();
    const count = async (flag: string) => {
      await c.query("BEGIN"); await c.query("SELECT set_config('app.team_id', $1, true), set_config('app.ch', $2, true)", [owner.teamId, flag]);
      const n = (await c.query("SELECT count(*)::int AS n FROM numbering_series WHERE book = 'ch'")).rows[0].n as number;
      await c.query("ROLLBACK"); return n;
    };
    expect(await count("")).toBe(0);
    expect(await count("on")).toBe(2);
    await c.end();
  });
});

describe("company and numbering (S2-TC-05, S2-AT-06)", () => {
  it("saves company details and validates GSTIN", async () => {
    expect((await api.call("PUT", `${T()}/company`, { token: owner.token, body: { legalName: "Tulsi Textiles", gstin: "bad" } })).status).toBe(400);
    const ok = await api.call<{ legalName: string; gstin: string }>("PUT", `${T()}/company`, { token: owner.token, body: { legalName: "Tulsi Textiles", gstin: "24abcde1234f1z6" } });
    expect(ok.body).toMatchObject({ legalName: "Tulsi Textiles", gstin: "24ABCDE1234F1Z6" });
    // right shape but wrong check character, and a state that does not match the number
    expect((await api.call("PUT", `${T()}/company`, { token: owner.token, body: { legalName: "Tulsi Textiles", gstin: "24ABCDE1234F1Z5" } })).status).toBe(400);
    expect((await api.call("PUT", `${T()}/company`, { token: owner.token, body: { legalName: "Tulsi Textiles", gstin: "24ABCDE1234F1Z6", state: "Maharashtra" } })).status).toBe(400);
  });

  it("numbers rise without gaps or repeats, keep rising, and reset only on 1 April", async () => {
    const db = api.app.get(Db), svc = api.app.get(CompanyService);
    const take = (d: string, type = "invoice", book: "gst" | "ch" = "gst") =>
      db.tenant({ userId: owner.userId, teamId: owner.teamId, email: null }, () => svc.next(type, book, new Date(d)));
    const first = await Promise.all([take("2027-03-30T10:00:00Z"), take("2027-03-30T10:00:00Z"), take("2027-03-30T10:00:00Z")]); // concurrent
    expect(first.sort()).toEqual(["INV-0001", "INV-0002", "INV-0003"]);
    expect(await take("2027-03-31T23:00:00Z")).toBe("INV-0004");
    expect(await take("2027-04-01T00:30:00Z")).toBe("INV-0005"); // INV-{####} has no year in it, so a restart would repeat numbers: it keeps counting. Patterns with {FY} restart (see gst-place.int.test.ts)
    expect(await take("2027-04-02T00:30:00Z", "quotation")).toBe("QT-0001"); // series without yearly reset
    expect(await take("2028-06-02T00:30:00Z", "quotation")).toBe("QT-0002");
    expect(await take("2027-04-02T00:30:00Z", "order", "ch")).toBe("CHO/0001");
  });

  it("a pattern without a number part is refused", async () => {
    const n = (await api.call<{ id: string }[]>("GET", `${T()}/numbering`, { token: owner.token })).body[0]!;
    expect((await api.call("PATCH", `${T()}/numbering/${n.id}`, { token: owner.token, body: { pattern: "NOPE" } })).status).toBe(400);
  });
});

describe("company, prefs, usage and users (settings screens)", () => {
  it("saves bank and PAN details and validates them", async () => {
    expect((await api.call("PUT", `${T()}/company`, { token: owner.token, body: { pan: "bad" } })).status).toBe(400);
    const ok = await api.call<Record<string, string>>("PUT", `${T()}/company`, { token: owner.token, body: { legalName: "Shree Ganesh Textiles", tradeName: "SGT", pan: "abcde1234f", bankName: "State Bank of India", bankIfsc: "sbin0000123", upiId: "sge@upi", booksLockedTill: "2026-03-31" } });
    expect(ok.body).toMatchObject({ tradeName: "SGT", pan: "ABCDE1234F", bankIfsc: "SBIN0000123", upiId: "sge@upi", booksLockedTill: "2026-03-31" });
  });

  it("the logo must be a small PNG, JPEG or WebP data URL: the server refuses anything else", async () => {
    const def = (await api.call<Record<string, unknown>>("GET", `${T()}/prefs/branding`, { token: owner.token })).body;
    const put = (logo: string | null) => api.call("PUT", `${T()}/prefs/branding`, { token: owner.token, body: { ...def, logo } });
    expect((await put("data:image/png;base64,iVBORw0KGgo=")).status).toBe(200);
    expect((await put("data:image/png;base64," + "A".repeat(341_000))).status).toBe(400);
    expect((await put("data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=")).status).toBe(400);
    expect((await put("data:text/html;base64,PGI+")).status).toBe(400);
    expect((await put("https://evil.example/x.png")).status).toBe(400);
    expect((await put(null)).status).toBe(200);
  });

  it("preference blocks start as the design defaults, save, and are refused for non-editors", async () => {
    const def = await api.call<{ template: string; footerNote: string }>("GET", `${T()}/prefs/branding`, { token: owner.token });
    expect(def.body.template).toBe("modern");
    expect(def.body.footerNote).toBe("");
    const body = { ...def.body, template: "classic" };
    expect((await api.call<{ template: string }>("PUT", `${T()}/prefs/branding`, { token: owner.token, body })).body.template).toBe("classic");
    expect((await api.call<{ template: string }>("GET", `${T()}/prefs/branding`, { token: owner.token })).body.template).toBe("classic");
    expect((await api.call("PUT", `${T()}/prefs/branding`, { token: owner.token, body: { template: "x" } })).status).toBe(400);
    expect((await api.call("GET", `${T()}/prefs/nope`, { token: owner.token })).status).toBe(404);
    expect((await api.call("PUT", `${T()}/prefs/branding`, { token: members.accountant!.token, body })).status).toBe(403);
    expect((await api.call<{ list: unknown[] }>("GET", `${T()}/prefs/printers`, { token: owner.token })).body.list).toHaveLength(3);
  });

  it("the next number can only move forward", async () => {
    const inv = (await api.call<{ id: string; docType: string; book: string }[]>("GET", `${T()}/numbering`, { token: owner.token })).body.find((n) => n.docType === "receipt" && n.book === "gst")!;
    const up = await api.call<{ preview: string; next: number }>("PATCH", `${T()}/numbering/${inv.id}`, { token: owner.token, body: { next: 312, pattern: "RC-{####}" } });
    expect(up.body).toMatchObject({ next: 312, preview: "RC-0312" });
    expect((await api.call("PATCH", `${T()}/numbering/${inv.id}`, { token: owner.token, body: { next: 5 } })).status).toBe(400);
  });

  it("usage counts show how many products use a category", async () => {
    const cats = await list("categories");
    const silk = cats.find((c) => c.name === "Silk")!;
    await api.call("POST", `${T()}/products`, { token: owner.token, body: { designNo: "U-1", name: "Silk saree", categoryId: silk.id, sizeIds: [(await list("sizes"))[0]!.id] } });
    const u = (await api.call<Record<string, number>>("GET", `${T()}/masters/categories/usage`, { token: owner.token })).body;
    expect(u[silk.id]).toBe(1);
    expect(Object.values((await api.call<Record<string, number>>("GET", `${T()}/masters/godowns/usage`, { token: owner.token })).body)).toEqual([0]);
  });

  it("users list shows members and pending invites with name, phone and godown", async () => {
    await api.call("POST", `${T()}/masters/godowns`, { token: owner.token, body: { name: "Main shop", kind: "shop" } });
    const gd = (await list("godowns")).find((g) => g.name === "Main shop")!;
    const email = `meena-${Date.now()}@example.com`;
    const r = await api.call<{ link: string; mailed: boolean; users: { kind: string; name: string; phone: string; godown: string; status: string; role: string }[] }>("POST", `${T()}/users`, { token: owner.token, body: { name: "Meena Joshi", email, phone: "+91 98000 00000", role: "salesperson", godownId: gd.id } });
    expect(r.status).toBe(201);
    expect(r.body.link).toMatch(/\/invite\?token=[\w-]+$/);
    expect(r.body.mailed).toBe(true);
    expect(api.mailer.last(email)?.text).toContain(r.body.link);
    expect(r.body.users.find((u) => u.name === "Meena Joshi")).toMatchObject({ kind: "invite", status: "Invited", phone: "+91 98000 00000", godown: "Main shop", role: "salesperson" });
    expect(r.body.users[0]).toMatchObject({ role: "owner", godown: "All", status: "Active" });
    expect((await api.call("GET", `${T()}/users`, { token: members.salesperson!.token })).status).toBe(403);
  });
});

describe("P1 settings fixes", () => {
  it("Numbering lists every normal series, even ones never used yet", async () => {
    const n = (await api.call<{ docType: string; book: string }[]>("GET", `${T()}/numbering`, { token: owner.token })).body;
    for (const t of ["quotation", "bill", "debit_note", "payment", "challan"]) expect(n.some((x) => x.docType === t && x.book === "gst"), t).toBe(true);
  });

  it("the menu-parts switch is readable by the whole team and starts off for a new company", async () => {
    const m = await api.call<Record<string, boolean>>("GET", `${T()}/modules`, { token: members.salesperson!.token });
    expect(m.body).toEqual({ production: false, staff: false, crm: false, eInvoice: false });
    expect((await api.call("PUT", `${T()}/prefs/modules`, { token: members.salesperson!.token, body: { production: true, staff: true, crm: true, eInvoice: true } })).status).toBe(403);
    await api.call("PUT", `${T()}/prefs/modules`, { token: owner.token, body: { production: true, staff: false, crm: false, eInvoice: false } });
    expect((await api.call<Record<string, boolean>>("GET", `${T()}/modules`, { token: members.staff!.token })).body.production).toBe(true);
  });

  it("a person can change their own name and mobile", async () => {
    const r = await api.call<{ name: string; phone: string }>("PATCH", "/auth/me", { token: owner.token, body: { name: "Asha Shah", phone: "+91 98250 10009" } });
    expect(r.body).toMatchObject({ name: "Asha Shah", phone: "+91 98250 10009" });
    const me = await api.call<{ name: string; phone: string }>("GET", "/auth/me", { token: owner.token });
    expect(me.body).toMatchObject({ name: "Asha Shah", phone: "+91 98250 10009" });
    expect((await api.call("PATCH", "/auth/me", { token: owner.token, body: { name: "", phone: "" } })).status).toBe(400);
    expect((await api.call("PATCH", "/auth/me", { token: owner.token, body: { name: "A", phone: "abc" } })).status).toBe(400);
  });
});
