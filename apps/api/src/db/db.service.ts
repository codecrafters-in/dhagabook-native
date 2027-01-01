import { AsyncLocalStorage } from "node:async_hooks";
import { Inject, Injectable, OnModuleDestroy } from "@nestjs/common";
import type { RoleAccess } from "@dhagabook/shared";
import { Pool, type PoolClient, type QueryResultRow } from "pg";
import { cashBookOn } from "../common/env";
import { PLAN_COLUMNS, planOf, type PlanRow } from "../plan/rules";
import { CONFIG, type AppConfig } from "../config";

export interface TenantContext { userId: string; teamId: string | null; email: string | null }

export interface TenantInfo { role: string | null; /** What `can` is asked with: the ready-made role, or the access of a role the company made. */ may: string | RoleAccess | null; ch: boolean; chManager: boolean; /** The plan has ended: nothing new can be saved. */ locked: boolean }

export class TeamAccessError extends Error { constructor() { super("No access to this team"); } }

const als = new AsyncLocalStorage<PoolClient>();
const counts = new WeakMap<PoolClient, number>();
const SLOW_MS = Number(process.env.SLOW_QUERY_MS ?? 500);
/** Number of queries in the last finished request transaction; read by the query-budget tests (QUERY_BUDGET=1). */
export const budget = { last: 0 };

/**
 * The only way the API touches the database. Two modes:
 *  - system(): no tenant context. For identity tables (users, sessions, OTP) used by the auth flow.
 *  - tenant(): one transaction per request with app.user_id / app.team_id / app.user_email set via
 *    SET LOCAL semantics (set_config(..., true)), so row-level security applies. q() outside either mode throws.
 */
@Injectable()
export class Db implements OnModuleDestroy {
  readonly pool: Pool;
  constructor(@Inject(CONFIG) config: AppConfig) {
    this.pool = new Pool({ connectionString: config.databaseUrl, max: Number(process.env.DB_POOL_MAX ?? 20) });
  }

  async onModuleDestroy() { await this.pool.end(); }

  private async inTx<T>(setup: (c: PoolClient) => Promise<void>, fn: () => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(`SET LOCAL statement_timeout = ${Number(process.env.STATEMENT_TIMEOUT_MS ?? 15000)}`);
      await client.query("SET LOCAL TIME ZONE 'Asia/Kolkata'"); // current_date and date casts are the Indian day, not the UTC day
      counts.set(client, 0);
      await setup(client);
      const out = await als.run(client, fn);
      await client.query("COMMIT");
      if (process.env.QUERY_BUDGET) budget.last = counts.get(client) ?? 0;
      return out;
    } catch (e) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw e;
    } finally {
      client.release();
    }
  }

  /** A transaction with extra settings and no user or team: used by signed public reads (one image) only. */
  scoped<T>(settings: Record<string, string>, fn: () => Promise<T>): Promise<T> {
    return this.inTx(async (c) => { for (const [k, v] of Object.entries(settings)) await c.query("SELECT set_config($1, $2, true)", [k, v]); }, fn);
  }

  system<T>(fn: () => Promise<T>): Promise<T> {
    return this.inTx(async () => undefined, fn);
  }

  /**
   * Request transaction with row-level security context. When a team is requested, membership is verified
   * first (as the user); only then is app.team_id set. A removed member therefore loses access at once.
   */
  tenant<T>(ctx: TenantContext, fn: (info: TenantInfo) => Promise<T>): Promise<T> {
    const info: TenantInfo = { role: null, may: null, ch: false, chManager: false, locked: false };
    return this.inTx(async (c) => {
      await c.query("SELECT set_config('app.user_id', $1, true), set_config('app.user_email', $2, true), set_config('app.team_id', '', true)", [ctx.userId, ctx.email ?? ""]);
      if (ctx.teamId) {
        const m = await c.query<{ role: string; access: RoleAccess | null; ch_access: boolean; ch_manager: boolean; ch_enabled: boolean } & PlanRow>(`SELECT m.role, r.access, m.ch_access, m.ch_manager, t.ch_enabled, ${PLAN_COLUMNS} FROM team_members m JOIN teams t ON t.id = m.team_id LEFT JOIN team_roles r ON r.team_id = m.team_id AND r.id = m.role_id WHERE m.team_id = $1 AND m.user_id = $2`, [ctx.teamId, ctx.userId]);
        const row = m.rows[0];
        if (!row) throw new TeamAccessError();
        info.locked = planOf(row).stage === "locked";
        const owner = row.role === "owner";
        const book = row.ch_enabled && cashBookOn();
        info.role = row.role; info.may = row.role === "custom" ? row.access : row.role; info.chManager = book && (owner || row.ch_manager); info.ch = book && (info.chManager || row.ch_access); // an owner can switch the whole CH book off for the team
        await c.query("SELECT set_config('app.team_id', $1, true), set_config('app.ch', $2, true)", [ctx.teamId, info.ch ? "on" : ""]);
      }
    }, () => fn(info));
  }

  /** Is the active company's plan over? For the public links and the daily run, which do not go through tenant(). */
  async planLocked(): Promise<boolean> {
    const t = await this.one<PlanRow>(`SELECT ${PLAN_COLUMNS} FROM teams t WHERE t.id = app_tid()`);
    return !!t && planOf(t).stage === "locked";
  }

  /** Run a query on the current request's transaction. */
  async q<R extends QueryResultRow = QueryResultRow>(sql: string, params: unknown[] = []): Promise<R[]> {
    const client = als.getStore();
    if (!client) throw new Error("No database context: wrap the call in db.system() or db.tenant()");
    counts.set(client, (counts.get(client) ?? 0) + 1);
    const t = Date.now();
    try { return (await client.query<R>(sql, params)).rows; }
    finally { const ms = Date.now() - t; if (ms >= SLOW_MS) console.warn(`slow query ${ms}ms: ${sql.replace(/\s+/g, " ").slice(0, 160)}`); }
  }

  async one<R extends QueryResultRow = QueryResultRow>(sql: string, params: unknown[] = []): Promise<R | undefined> {
    return (await this.q<R>(sql, params))[0];
  }
}
