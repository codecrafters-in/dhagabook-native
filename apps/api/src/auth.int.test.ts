import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bootApi, type TestApi } from "./testing/api";
import type { TokenPair } from "@dhagabook/shared";
import { Client } from "pg";

let api: TestApi;
beforeAll(async () => { api = await bootApi(); });
afterAll(async () => { await api.app.close(); });

describe("S1-TC-01 sign up", () => {
  it("creates an account and returns tokens", async () => {
    const email = api.uniqueEmail("signup");
    const r = await api.call<TokenPair>("POST", "/auth/signup", { body: { email, password: "correct-horse-battery", name: "Asha" } });
    expect(r.status).toBe(201);
    expect(r.body.accessToken).toBeTruthy();
    expect(api.mailer.code(email)).toMatch(/^\d{6}$/);
  });
  it("rejects invalid email, short password, missing name", async () => {
    for (const body of [{ email: "nope", password: "correct-horse-battery", name: "A" }, { email: api.uniqueEmail(), password: "short", name: "A" }, { email: api.uniqueEmail(), password: "correct-horse-battery", name: "" }]) {
      expect((await api.call("POST", "/auth/signup", { body })).status).toBe(400);
    }
  });
  it("keeps the new account when the email with the code cannot be sent, and a later code still verifies it", async () => {
    const email = api.uniqueEmail("nomail"), password = "correct-horse-battery", send = api.mailer.send;
    api.mailer.send = async () => { throw new Error("Email provider refused the message (422)"); };
    let r;
    try { r = await api.call<TokenPair>("POST", "/auth/signup", { body: { email, password, name: "Asha" } }); } finally { api.mailer.send = send; }
    expect(r.status).toBe(201);
    expect((await api.call("GET", "/auth/me", { token: r.body.accessToken })).body).toMatchObject({ email, emailVerified: false });
    expect((await api.call("POST", "/auth/login", { body: { email, password } })).status).toBe(200);
    expect((await api.call("POST", "/auth/resend-verification", { token: r.body.accessToken })).status).toBe(204);
    expect((await api.call("POST", "/auth/verify-email", { body: { email, code: api.mailer.code(email) } })).status).toBe(204);
  });
  it("rejects a duplicate email, ignoring case", async () => {
    const u = await api.newUser("dup");
    const r = await api.call("POST", "/auth/signup", { body: { email: u.email.toUpperCase(), password: "another-long-password", name: "X" } });
    expect(r.status).toBe(409);
  });
  it("never stores the password in clear text", async () => {
    const u = await api.newUser("hash");
    const db = new Client({ connectionString: process.env.TEST_ADMIN_URL });
    await db.connect();
    const { rows } = await db.query("SELECT password_hash FROM users WHERE email = $1", [u.email]);
    await db.end();
    expect(rows[0].password_hash).toMatch(/^\$argon2id\$/);
  });
});

describe("login and lockout (S1-TC-02)", () => {
  it("signs in with the right password and fails with a wrong one or an unknown email (same message)", async () => {
    const u = await api.newUser("login");
    expect((await api.call("POST", "/auth/login", { body: { email: u.email, password: u.password } })).status).toBe(200);
    const wrong = await api.call("POST", "/auth/login", { body: { email: u.email, password: "wrong-password-x" } });
    const unknown = await api.call("POST", "/auth/login", { body: { email: api.uniqueEmail("ghost"), password: "wrong-password-x" } });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(unknown.body.message).toBe(wrong.body.message);
  });
  it("locks the account after 5 wrong passwords, even for the right password", async () => {
    const u = await api.newUser("lock");
    for (let i = 0; i < 5; i++) expect((await api.call("POST", "/auth/login", { body: { email: u.email, password: "wrong-password-x" } })).status).toBe(401);
    expect((await api.call("POST", "/auth/login", { body: { email: u.email, password: u.password } })).status).toBe(429);
  });
});

describe("one-time codes (S1-TC-03)", () => {
  it("signs in with a code, which proves the email", async () => {
    const u = await api.newUser("otp", { verify: false });
    expect((await api.call("POST", "/auth/otp/request", { body: { email: u.email } })).status).toBe(204);
    const code = api.mailer.code(u.email)!;
    const r = await api.call<TokenPair>("POST", "/auth/otp/verify", { body: { email: u.email, code } });
    expect(r.status).toBe(200);
    expect((await api.call("GET", "/auth/me", { token: r.body.accessToken })).body.emailVerified).toBe(true);
  });
  it("refuses a code a second time", async () => {
    const u = await api.newUser("otp2");
    await api.call("POST", "/auth/otp/request", { body: { email: u.email } });
    const code = api.mailer.code(u.email)!;
    expect((await api.call("POST", "/auth/otp/verify", { body: { email: u.email, code } })).status).toBe(200);
    expect((await api.call("POST", "/auth/otp/verify", { body: { email: u.email, code } })).status).toBe(401);
  });
  it("refuses a wrong code and burns the code after 5 wrong tries", async () => {
    const u = await api.newUser("otp3");
    await api.call("POST", "/auth/otp/request", { body: { email: u.email } });
    const good = api.mailer.code(u.email)!;
    const bad = good === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) expect((await api.call("POST", "/auth/otp/verify", { body: { email: u.email, code: bad } })).status).toBe(401);
    expect((await api.call("POST", "/auth/otp/verify", { body: { email: u.email, code: good } })).status).toBe(401);
  });
  it("refuses an expired code", async () => {
    const u = await api.newUser("otp4");
    await api.call("POST", "/auth/otp/request", { body: { email: u.email } });
    const code = api.mailer.code(u.email)!;
    const db = new Client({ connectionString: process.env.TEST_ADMIN_URL });
    await db.connect();
    await db.query("UPDATE otp_codes SET expires_at = now() - interval '1 minute' WHERE lower(email) = $1", [u.email]);
    await db.end();
    expect((await api.call("POST", "/auth/otp/verify", { body: { email: u.email, code } })).status).toBe(401);
  });
  it("does not reveal whether an email has an account", async () => {
    const before = api.mailer.sent.length;
    expect((await api.call("POST", "/auth/otp/request", { body: { email: api.uniqueEmail("nobody") } })).status).toBe(204);
    expect(api.mailer.sent.length).toBe(before);
  });
});

describe("forgot password", () => {
  it("resets the password, ends all sessions, and the old password stops working", async () => {
    const u = await api.newUser("reset");
    await api.call("POST", "/auth/forgot-password", { body: { email: u.email } });
    const code = api.mailer.code(u.email)!;
    expect((await api.call("POST", "/auth/reset-password", { body: { email: u.email, code, newPassword: "brand-new-password-1" } })).status).toBe(204);
    expect((await api.call("GET", "/auth/me", { token: u.token })).status).toBe(401);
    expect((await api.call("POST", "/auth/login", { body: { email: u.email, password: u.password } })).status).toBe(401);
    expect((await api.call("POST", "/auth/login", { body: { email: u.email, password: "brand-new-password-1" } })).status).toBe(200);
  });
});

describe("sessions (S1-TC-04)", () => {
  it("rotates refresh tokens: the old one is rejected and, if replayed, kills the whole session", async () => {
    const u = await api.newUser("rot");
    const first = u.tokens;
    const second = (await api.call<TokenPair>("POST", "/auth/refresh", { body: { refreshToken: first.refreshToken } })).body;
    expect(second.refreshToken).not.toBe(first.refreshToken);
    // Two tabs using the same token a moment apart is not theft: the session carries on.
    const twin = await api.call<TokenPair>("POST", "/auth/refresh", { body: { refreshToken: first.refreshToken } });
    expect(twin.status).toBe(200);
    const db = new Client({ connectionString: process.env.TEST_ADMIN_URL });
    await db.connect();
    await db.query("UPDATE refresh_sessions SET revoked_at = now() - interval '1 hour' WHERE revoked_at IS NOT NULL AND user_id = (SELECT id FROM users WHERE email = $1)", [u.email]); // age the rotated tokens past the grace window
    await db.end();
    expect((await api.call("POST", "/auth/refresh", { body: { refreshToken: first.refreshToken } })).status).toBe(401); // a late replay is treated as theft
    expect((await api.call("POST", "/auth/refresh", { body: { refreshToken: second.refreshToken } })).status).toBe(401); // family revoked
    expect((await api.call("GET", "/auth/me", { token: second.accessToken })).status).toBe(401);
  });
  it("logout ends only this session; logout-all ends every session", async () => {
    const u = await api.newUser("out");
    const other = (await api.call<TokenPair>("POST", "/auth/login", { body: { email: u.email, password: u.password, device: "phone" } })).body;
    expect((await api.call("GET", "/auth/sessions", { token: u.token })).body).toHaveLength(2);
    expect((await api.call("POST", "/auth/logout", { token: u.token })).status).toBe(204);
    expect((await api.call("GET", "/auth/me", { token: u.token })).status).toBe(401);
    expect((await api.call("GET", "/auth/me", { token: other.accessToken })).status).toBe(200);
    expect((await api.call("POST", "/auth/logout-all", { token: other.accessToken })).status).toBe(204);
    expect((await api.call("GET", "/auth/me", { token: other.accessToken })).status).toBe(401);
  });
  it("rejects missing, malformed and tampered tokens", async () => {
    const u = await api.newUser("tok");
    expect((await api.call("GET", "/auth/me")).status).toBe(401);
    expect((await api.call("GET", "/auth/me", { token: "garbage" })).status).toBe(401);
    expect((await api.call("GET", "/auth/me", { token: u.token.slice(0, -3) + "abc" })).status).toBe(401);
  });
});
