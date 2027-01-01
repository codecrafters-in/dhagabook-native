import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { Client } from "pg";
import { planAddDays, planAddMonths, type AdminCompanies, type TeamSummary } from "@dhagabook/shared";
import { bootApi, type TestApi } from "./testing/api";
import { istToday } from "./today";

let api: TestApi, db: Client;
beforeAll(async () => { api = await bootApi(); db = new Client({ connectionString: process.env.TEST_ADMIN_URL }); await db.connect(); });
afterAll(async () => { await db.end(); await api.app.close(); });
afterEach(() => { for (const k of ["PAID_FROM", "ADMIN_EMAILS", "PLAN_URL"]) delete process.env[k]; });
const T = istToday();
const old = (id: string) => db.query("UPDATE teams SET created_at = now() - interval '400 days' WHERE id = $1", [id]);
const party = (o: { token: string; teamId: string }) => api.call("POST", `/teams/${o.teamId}/parties`, { token: o.token, body: { name: `P ${Math.random()}`, kinds: ["customer"], phone: `98${Math.floor(1e7 + Math.random() * 8.9e7)}` } });
const plan = async (o: { token: string; teamId: string }) => (await api.call<TeamSummary[]>("GET", "/teams", { token: o.token })).body.find((x) => x.id === o.teamId)!.plan;

describe("free and paid", () => {
  it("no date, or a date that cannot be read: free for everyone", async () => {
    const o = await api.newOwner("Free"); await old(o.teamId);
    expect(await plan(o)).toBeUndefined(); expect((await party(o)).status).toBe(201);
    process.env.PAID_FROM = "1 July 2020";
    expect(await plan(o)).toBeUndefined(); expect((await party(o)).status).toBe(201);
  });

  it("after the end: reading works, saving is refused, leaving and deleting still work, and a payment opens it again", async () => {
    const o = await api.newOwner("Late"), s = await api.joinTeam(o, "Helper"), admin = await api.newUser("Boss"); await old(o.teamId);
    process.env.PAID_FROM = planAddDays(T, -3); process.env.PLAN_URL = "https://example.com/plans";
    expect(await plan(o)).toMatchObject({ stage: "grace", url: "https://example.com/plans" }); expect((await party(o)).status).toBe(201);
    process.env.PAID_FROM = planAddDays(T, -30);
    expect((await plan(o))?.stage).toBe("locked");
    const no = await party(o); expect(no.status).toBe(402); expect(no.body.message).toMatch(/plan has ended/); expect(no.body.message).not.toMatch(/http|website|pay/i);
    for (const p of ["parties", "company", "reports/dashboard"]) expect((await api.call("GET", `/teams/${o.teamId}/${p}`, { token: o.token })).status, p).toBe(200);
    expect((await api.call("POST", `/teams/${o.teamId}/leave`, { token: s.token })).status).toBe(204);

    process.env.ADMIN_EMAILS = `someone@example.com, ${admin.email.toUpperCase()}`;
    const list = (await api.call<AdminCompanies>("GET", `/admin/companies?q=${o.email}`, { token: admin.token })).body;
    expect(list).toMatchObject({ found: 1, rows: [{ id: o.teamId, people: 1, paidUntil: null, owner: { email: o.email }, plan: { stage: "locked" } }] });
    const paid = await api.call("POST", `/admin/companies/${o.teamId}/plan`, { token: admin.token, body: { months: 1, note: "UPI 123" } });
    expect(paid.body).toMatchObject({ paidUntil: planAddMonths(planAddDays(T, -1), 1), last: { note: "UPI 123" } });
    expect((await party(o)).status).toBe(201);
    expect((await api.call("POST", `/admin/companies/${o.teamId}/plan`, { token: admin.token, body: { until: null } })).body.paidUntil).toBeNull();
    expect((await party(o)).status).toBe(402);
    expect((await api.call("POST", "/auth/delete-account", { token: o.token, body: { password: o.password, confirm: "DELETE" } })).status).toBe(204);
  });

  it("a new company has its own free days after the date", async () => {
    process.env.PAID_FROM = planAddDays(T, -100);
    const o = await api.newOwner("New"); expect(await plan(o)).toBeUndefined(); expect((await party(o)).status).toBe(201);
  });

  it("the companies page is only for a verified admin email", async () => {
    const o = await api.newOwner("Nosy"), raw = await api.newUser("Raw", { verify: false });
    expect((await api.call("GET", "/admin/companies", { token: o.token })).status).toBe(404);
    process.env.ADMIN_EMAILS = raw.email;
    expect((await api.call("GET", "/admin/companies", { token: raw.token })).status).toBe(404);
    expect((await api.call("POST", `/admin/companies/${o.teamId}/plan`, { token: o.token, body: { months: 12 } })).status).toBe(404);
    expect((await api.call("GET", "/admin/companies")).status).toBe(401);
  });
});
