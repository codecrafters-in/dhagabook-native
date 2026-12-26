import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import type { TokenPair } from "@dhagabook/shared";
import { configureApp, fastifyAdapter } from "../app";
import { AppModule } from "../app.module";
import { CapturingMailer, MAILER } from "../auth/mailer";
import { CONFIG, type AppConfig } from "../config";

export interface Res<T = any> { status: number; body: T } // eslint-disable-line @typescript-eslint/no-explicit-any

export class TestApi {
  constructor(readonly app: NestFastifyApplication, readonly mailer: CapturingMailer) {}

  async call<T = any>(method: string, url: string, o: { token?: string; body?: unknown; raw?: { data: Buffer; type: string } } = {}): Promise<Res<T>> { // eslint-disable-line @typescript-eslint/no-explicit-any
    const res = await this.app.inject({ method: method as "GET", url, headers: { ...(o.token ? { authorization: `Bearer ${o.token}` } : {}), ...(o.raw ? { "content-type": o.raw.type } : {}) }, ...(o.raw ? { payload: o.raw.data } : o.body !== undefined ? { payload: o.body as object } : {}) });
    let body: unknown = res.body;
    try { body = res.body ? JSON.parse(res.body) : undefined; } catch { /* plain text */ }
    return { status: res.statusCode, body: body as T };
  }

  private seq = 0;
  uniqueEmail(tag = "u") { return `${tag.toLowerCase()}-${Date.now()}-${this.seq++}-${Math.random().toString(36).slice(2, 6)}@example.com`; }

  /** Sign up, verify the email with the code that was "emailed", and sign in. */
  async newUser(tag = "u", opts: { verify?: boolean; password?: string } = {}) {
    const email = this.uniqueEmail(tag);
    const password = opts.password ?? "correct-horse-battery";
    const su = await this.call<TokenPair>("POST", "/auth/signup", { body: { email, password, name: tag } });
    if (su.status !== 201) throw new Error(`signup failed: ${su.status} ${JSON.stringify(su.body)}`);
    if (opts.verify !== false) {
      const v = await this.call("POST", "/auth/verify-email", { body: { email, code: this.mailer.code(email) } });
      if (v.status !== 204) throw new Error(`verify failed: ${v.status}`);
    }
    return { email, password, tokens: su.body, token: su.body.accessToken };
  }

  /** A verified user who owns a new team; returns a token already scoped to that team. */
  async newOwner(tag = "owner") {
    const u = await this.newUser(tag);
    const t = await this.call<TokenPair & { team: { id: string } }>("POST", "/teams", { token: u.token, body: { name: `${tag} team` } });
    if (t.status !== 201) throw new Error(`create team failed: ${t.status} ${JSON.stringify(t.body)}`);
    // New companies start with the CH (second book) off; the test harness switches it on so existing scenarios keep working.
    const on = await this.call("PUT", `/teams/${t.body.team.id}/books`, { token: t.body.accessToken, body: { chEnabled: true } });
    if (on.status >= 300) throw new Error(`switch CH on failed: ${on.status} ${JSON.stringify(on.body)}`);
    // New companies also start with a "Cash" account; the harness takes it out so each scenario makes the accounts it needs.
    const accounts = `/teams/${t.body.team.id}/accounts`;
    for (const x of (await this.call<{ id: string }[]>("GET", accounts, { token: t.body.accessToken })).body) { await this.call("DELETE", `${accounts}/${x.id}`, { token: t.body.accessToken }); await this.call("DELETE", `/teams/${t.body.team.id}/archive/account/${x.id}`, { token: t.body.accessToken }); }
    const userId = (await this.call("GET", "/auth/me", { token: u.token })).body.userId as string;
    return { ...u, userId, teamId: t.body.team.id, token: t.body.accessToken, tokens: t.body as TokenPair };
  }

  /** Invite `email` into `teamId` as `role` and accept it as that (verified) user. */
  async joinTeam(owner: { token: string; teamId: string }, tag: string, role = "staff") {
    const u = await this.newUser(tag);
    const inv = await this.call("POST", `/teams/${owner.teamId}/invites`, { token: owner.token, body: { email: u.email, role } });
    if (inv.status !== 201) throw new Error(`invite failed: ${inv.status}`);
    const acc = await this.call<TokenPair>("POST", "/invites/accept", { token: u.token, body: { token: this.mailer.token(u.email) } });
    if (acc.status !== 200) throw new Error(`accept failed: ${acc.status} ${JSON.stringify(acc.body)}`);
    const userId = (await this.call("GET", "/auth/me", { token: u.token })).body.userId as string;
    return { ...u, userId, token: acc.body.accessToken, tokens: acc.body };
  }
}

export async function bootApi(over: Partial<AppConfig> & { rateLimit?: AppConfig["rateLimit"] } = {}): Promise<TestApi> {
  const mailer = new CapturingMailer();
  const cfg: AppConfig = {
    databaseUrl: process.env.TEST_USER_URL!,
    jwtSecret: "test-secret-test-secret-test-secret-123",
    accessTtlSeconds: 900,
    refreshTtlDays: 30,
    rateLimit: { auth: 10_000, other: 100_000, windowMs: 60_000 },
    ...over,
  };
  cfg.rateLimit = { scope: `t${Math.random().toString(36).slice(2)}`, ...cfg.rateLimit };
  const mod = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(CONFIG).useValue(cfg).overrideProvider(MAILER).useValue(mailer).compile();
  const app = mod.createNestApplication<NestFastifyApplication>(fastifyAdapter(), { logger: process.env.DEBUG_API ? ["error"] : false });
  await configureApp(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  return new TestApi(app, mailer);
}
