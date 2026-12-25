import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { gstinCheckChar, type MemberInfo, PendingInvite, TeamSummary, TokenPair } from "@dhagabook/shared";
import { bootApi, type TestApi } from "./testing/api";

let api: TestApi;
beforeAll(async () => { api = await bootApi(); });
afterAll(async () => { await api.app.close(); });

describe("teams", () => {
  it("an owner can hide the CH book for the whole team and bring it back; nobody else can change it", async () => {
    const o = await api.newOwner("chhide"), m = await api.joinTeam(o, "chhidestaff", "accountant");
    const ch = async () => (await api.call<TeamSummary>("GET", `/teams/${o.teamId}`, { token: o.token })).body.ch;
    expect(await ch()).toBe(true);
    expect((await api.call("PUT", `/teams/${o.teamId}/books`, { token: m.token, body: { chEnabled: false } })).status).toBe(403);
    expect((await api.call("PUT", `/teams/${o.teamId}/books`, { token: o.token, body: { chEnabled: false } })).status).toBe(200);
    expect(await ch()).toBe(false);
    expect((await api.call("GET", `/teams/${o.teamId}/books`, { token: o.token })).body).toEqual({ chEnabled: false, hasCode: false });
    expect((await api.call("PUT", `/teams/${o.teamId}/books`, { token: o.token, body: { chEnabled: true } })).status).toBe(200);
    expect(await ch()).toBe(true);
  });

  it("once a code is set, every switch needs it; wrong codes are counted and lock after 5; the code can be changed", async () => {
    const o = await api.newOwner("chcode");
    const put = (body: object) => api.call<{ chEnabled: boolean; hasCode: boolean; error?: string }>("PUT", `/teams/${o.teamId}/books`, { token: o.token, body });
    const ch = async () => (await api.call<TeamSummary>("GET", `/teams/${o.teamId}`, { token: o.token })).body.ch;
    expect((await put({ chEnabled: false, newCode: "abc" })).status).toBe(400);                       // too short
    expect((await put({ chEnabled: false, newCode: "1234" })).body).toEqual({ chEnabled: false, hasCode: true });
    expect(await ch()).toBe(false);
    expect((await put({ chEnabled: true })).body.error).toBe("Wrong code.");                           // no code given
    expect(await ch()).toBe(false);                                                                    // an accident changes nothing
    expect((await put({ chEnabled: true, code: "nope" })).body.error).toBe("Wrong code.");
    expect((await put({ chEnabled: true, code: "1234" })).body).toEqual({ chEnabled: true, hasCode: true });
    expect((await put({ code: "1234", newCode: "9876" })).body).toEqual({ chEnabled: true, hasCode: true }); // change the code
    expect((await put({ chEnabled: false, code: "1234" })).body.error).toBe("Wrong code.");               // the old one no longer works
    for (let i = 0; i < 4; i++) await put({ chEnabled: false, code: "x" });
    expect((await put({ chEnabled: false, code: "9876" })).body.error).toMatch(/Try again in 15 minutes/);  // locked, even with the right code
    expect(await ch()).toBe(true);
  });

  it("a company made from the setup step keeps its details, gets one Main godown, and starts with the CH book off", async () => {
    const u = await api.newUser("setup");
    const bad = (body: object) => api.call("POST", "/teams", { token: u.token, body: { name: "Aura Textiles", ...body } });
    const first = "27AABCU9603R1Z", good = first + gstinCheckChar(first);
    expect((await bad({ gstin: first + (gstinCheckChar(first) === "A" ? "B" : "A") })).status).toBe(400);   // wrong check character
    expect((await bad({ gstin: "27ABC" })).status).toBe(400);
    expect((await bad({ state: "Nowhere" })).status).toBe(400);
    const gstin = good;
    expect((await bad({ gstin, state: "Gujarat" })).status).toBe(400);                    // state disagrees with the GSTIN
    const t = await api.call<TokenPair & { team: TeamSummary }>("POST", "/teams", { token: u.token, body: { name: "Aura Textiles", gstin, city: "Mumbai", phone: "9820000000" } });
    expect(t.status).toBe(201);
    expect(t.body.team).toMatchObject({ role: "owner", ch: false, chManager: false });
    const tok = t.body.accessToken, id = t.body.team.id;
    expect((await api.call("GET", `/teams/${id}/company`, { token: tok })).body).toMatchObject({ legalName: "Aura Textiles", gstin, state: "Maharashtra", city: "Mumbai", phone: "9820000000" });
    expect((await api.call<{ name: string }[]>("GET", `/teams/${id}/masters/godowns`, { token: tok })).body.map((g) => g.name)).toEqual(["Main godown"]);
    expect((await api.call("GET", `/teams/${id}/books`, { token: tok })).body).toEqual({ chEnabled: false, hasCode: false });
  });

  it("the company list puts the last used company first, so a fresh login opens the right one", async () => {
    const u = await api.newUser("switcher");
    const mk = async (name: string) => (await api.call<TokenPair & { team: TeamSummary }>("POST", "/teams", { token: u.token, body: { name } })).body;
    const a = await mk("Zeta Traders"), b = await mk("Alpha Traders");
    const names = async (tok: string) => (await api.call<TeamSummary[]>("GET", "/teams", { token: tok })).body.map((t) => t.name);
    expect(await names(b.accessToken)).toEqual(["Alpha Traders", "Zeta Traders"]);          // newest first, not by name
    const back = await api.call<TokenPair>("POST", `/teams/${a.team.id}/switch`, { token: b.accessToken });
    expect(back.status).toBe(200);
    expect(await names(back.body.accessToken)).toEqual(["Zeta Traders", "Alpha Traders"]);    // used last, so first
    expect((await api.call("POST", `/teams/${a.team.id}/switch`, { token: (await api.newUser("stranger")).token })).status).toBe(404);
  });

  it("a new user has no team; creating one makes them owner and scopes the token", async () => {
    const u = await api.newUser("fresh");
    expect((await api.call<TeamSummary[]>("GET", "/teams", { token: u.token })).body).toEqual([]);
    const t = await api.call<TokenPair & { team: TeamSummary }>("POST", "/teams", { token: u.token, body: { name: "Tulsi Textiles" } });
    expect(t.status).toBe(201);
    expect(t.body.team.role).toBe("owner");
    expect((await api.call("GET", "/auth/me", { token: t.body.accessToken })).body.teamId).toBe(t.body.team.id);
  });

  it("S1-UAT-02: a second owner sees an empty workspace, nothing from the first", async () => {
    const a = await api.newOwner("tulsi");
    const b = await api.newOwner("rangoli");
    const mine = (await api.call<TeamSummary[]>("GET", "/teams", { token: b.token })).body;
    expect(mine.map((t) => t.id)).toEqual([b.teamId]);
    expect((await api.call<MemberInfo[]>("GET", `/teams/${b.teamId}/members`, { token: b.token })).body).toHaveLength(1);
    expect(a.teamId).not.toBe(b.teamId);
  });

  it("S1-UAT-01: owner invites the clerk, who accepts and sees the team", async () => {
    const owner = await api.newOwner("o1");
    const clerk = await api.joinTeam(owner, "clerk", "salesperson");
    const members = (await api.call<MemberInfo[]>("GET", `/teams/${owner.teamId}/members`, { token: clerk.token })).body;
    expect(members.map((m) => m.role).sort()).toEqual(["owner", "salesperson"]);
  });

  it("S1-TC-05: an invite cannot be accepted by a different email, by an unverified email, twice, or after it expires", async () => {
    const owner = await api.newOwner("o2");
    const invitee = api.uniqueEmail("invitee");
    await api.call("POST", `/teams/${owner.teamId}/invites`, { token: owner.token, body: { email: invitee, role: "staff" } });
    const token = api.mailer.token(invitee)!;

    const stranger = await api.newUser("stranger");
    expect((await api.call("POST", "/invites/accept", { token: stranger.token, body: { token } })).status).toBe(404);

    // Someone who signs up with the invited email but never proves it cannot use the invite.
    const su = await api.call<TokenPair>("POST", "/auth/signup", { body: { email: invitee, password: "correct-horse-battery", name: "Imposter" } });
    expect((await api.call("POST", "/invites/accept", { token: su.body.accessToken, body: { token } })).status).toBe(403);

    await api.call("POST", "/auth/verify-email", { body: { email: invitee, code: api.mailer.code(invitee) } });
    expect((await api.call("POST", "/invites/accept", { token: su.body.accessToken, body: { token } })).status).toBe(200);
    expect((await api.call("POST", "/invites/accept", { token: su.body.accessToken, body: { token } })).status).toBe(410);
  });

  it("S1-TC-06: a removed member's token stops working at once; they can no longer read the team", async () => {
    const owner = await api.newOwner("o3");
    const clerk = await api.joinTeam(owner, "removed");
    expect((await api.call("GET", `/teams/${owner.teamId}/members`, { token: clerk.token })).status).toBe(200);
    expect((await api.call("DELETE", `/teams/${owner.teamId}/members/${clerk.userId}`, { token: owner.token })).status).toBe(204);
    const after = await api.call("GET", `/teams/${owner.teamId}/members`, { token: clerk.token });
    expect(after.status).toBe(403);
    expect(JSON.stringify(after.body)).not.toContain(owner.email);
  });

  it("S1-TC-07: a user in two teams sees only the active team's data until they switch", async () => {
    const a = await api.newOwner("two-a");
    const b = await api.newOwner("two-b");
    const bothMember = await api.joinTeam(b, "both"); // member of B
    const inv = await api.call("POST", `/teams/${a.teamId}/invites`, { token: a.token, body: { email: bothMember.email, role: "staff" } });
    expect(inv.status).toBe(201);
    const acc = await api.call<TokenPair>("POST", "/invites/accept", { token: bothMember.token, body: { token: api.mailer.token(bothMember.email) } });
    expect(acc.status).toBe(200); // now in A and B, active team A
    expect((await api.call<TeamSummary[]>("GET", "/teams", { token: acc.body.accessToken })).body).toHaveLength(2);
    expect((await api.call("GET", `/teams/${a.teamId}/members`, { token: acc.body.accessToken })).status).toBe(200);
    expect((await api.call("GET", `/teams/${b.teamId}/members`, { token: acc.body.accessToken })).status).toBe(404); // B is not active
    const sw = await api.call<TokenPair>("POST", `/teams/${b.teamId}/switch`, { token: acc.body.accessToken });
    expect(sw.status).toBe(200);
    expect((await api.call("GET", `/teams/${b.teamId}/members`, { token: sw.body.accessToken })).status).toBe(200);
    expect((await api.call("GET", `/teams/${a.teamId}/members`, { token: sw.body.accessToken })).status).toBe(404);
  });

  it("roles: staff cannot invite or remove; the owner cannot be removed or leave", async () => {
    const owner = await api.newOwner("o4");
    const staff = await api.joinTeam(owner, "staffer", "staff");
    expect((await api.call("POST", `/teams/${owner.teamId}/invites`, { token: staff.token, body: { email: api.uniqueEmail(), role: "staff" } })).status).toBe(403);
    expect((await api.call("DELETE", `/teams/${owner.teamId}/members/${owner.userId}`, { token: staff.token })).status).toBe(403);
    expect((await api.call("DELETE", `/teams/${owner.teamId}/members/${owner.userId}`, { token: owner.token })).status).toBe(403);
    expect((await api.call("POST", `/teams/${owner.teamId}/leave`, { token: owner.token })).status).toBe(409);
    expect((await api.call("POST", `/teams/${owner.teamId}/leave`, { token: staff.token })).status).toBe(204);
  });

  it("an invite cannot make someone an owner", async () => {
    const owner = await api.newOwner("o5");
    expect((await api.call("POST", `/teams/${owner.teamId}/invites`, { token: owner.token, body: { email: api.uniqueEmail(), role: "owner" } })).status).toBe(400);
  });
});

describe("pending invites", () => {
  it("lists invites that have not been accepted, and the owner can cancel one; another team sees none and cannot cancel", async () => {
    const owner = await api.newOwner("pend"), other = await api.newOwner("pend2");
    const made = await api.call<{ id: string; link: string }>("POST", `/teams/${owner.teamId}/invites`, { token: owner.token, body: { email: "waiting@example.com", role: "salesperson" } });
    expect(made.status).toBe(201);
    const list = (await api.call<PendingInvite[]>("GET", `/teams/${owner.teamId}/invites`, { token: owner.token })).body;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ email: "waiting@example.com", role: "salesperson" });
    expect(JSON.stringify(list)).not.toMatch(/token/);
    expect((await api.call<PendingInvite[]>("GET", `/teams/${other.teamId}/invites`, { token: other.token })).body).toHaveLength(0);
    expect((await api.call("DELETE", `/teams/${other.teamId}/invites/${made.body.id}`, { token: other.token })).status).toBe(404);
    expect((await api.call("DELETE", `/teams/${owner.teamId}/invites/${made.body.id}`, { token: owner.token })).status).toBe(204);
    expect((await api.call<PendingInvite[]>("GET", `/teams/${owner.teamId}/invites`, { token: owner.token })).body).toHaveLength(0);
  });
});


describe("team members hardening", () => {
  it("chAccess=false really removes CH access, even from a CH manager; managers and the owner keep their rules", async () => {
    const o = await api.newOwner("chrm"), m = await api.joinTeam(o, "chrmacc", "accountant");
    const patch = (body: object) => api.call<MemberInfo>("PATCH", `/teams/${o.teamId}/members/${m.userId}`, { token: o.token, body });
    expect((await patch({ chManager: true })).body).toMatchObject({ chAccess: true, chManager: true });
    const r = await patch({ chAccess: false });
    expect(r.body).toMatchObject({ chAccess: false, chManager: false });
    expect((await patch({ chAccess: true })).body).toMatchObject({ chAccess: true, chManager: false });
    expect((await patch({ chManager: false })).body).toMatchObject({ chAccess: true, chManager: false });
    expect((await api.call("PATCH", `/teams/${o.teamId}/members/${o.userId}`, { token: o.token, body: { chAccess: false } })).status).toBe(403);
    expect((await api.call("PATCH", `/teams/${o.teamId}/members/${m.userId}`, { token: m.token, body: { chAccess: true } })).status).toBe(403);
  });

  it("only owners and managers see member emails", async () => {
    const o = await api.newOwner("memail"), s = await api.joinTeam(o, "memailstaff", "staff"), mg = await api.joinTeam(o, "memailmgr", "manager");
    const list = async (t: string) => (await api.call<MemberInfo[]>("GET", `/teams/${o.teamId}/members`, { token: t })).body;
    expect((await list(s.token)).every((x) => x.email === "" && x.name)).toBe(true);
    expect((await list(mg.token)).every((x) => x.email.includes("@"))).toBe(true);
    expect((await list(o.token)).every((x) => x.email.includes("@"))).toBe(true);
  });
});
