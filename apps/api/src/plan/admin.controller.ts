import { Body, Controller, Get, HttpCode, Injectable, NotFoundException, Param, ParseUUIDPipe, Post, Query, Req } from "@nestjs/common";
import { PlanChangeSchema, planExtend, type AdminCompanies, type AdminCompany, type PlanChange } from "@dhagabook/shared";
import { Authed, type AuthInfo, type AuthedRequest } from "../auth/auth.guard";
import { parse } from "../common/zod";
import { Db } from "../db/db.service";
import { istToday } from "../today";
import { isPlatformAdmin, PLAN_COLUMNS, planOf, planRules, type PlanRow } from "./rules";

const PAGE = 50;
type Row = PlanRow & { id: string; name: string; people: number; owner_name: string; owner_email: string; owner_phone: string; last_at: string | null; last_note: string | null; found: number };

/** The companies on the platform and until when each has paid. Nothing from inside a company is read here. */
@Injectable()
export class AdminService {
  constructor(private readonly db: Db) {}

  private as<T>(a: AuthInfo, fn: () => Promise<T>): Promise<T> {
    if (!isPlatformAdmin(a)) throw new NotFoundException(); // looks like it does not exist
    return this.db.tenant({ userId: a.userId, teamId: null, email: null }, async () => { await this.db.q("SELECT set_config('app.admin', 'on', true)"); return fn(); });
  }
  private async rows(where: string, p: unknown[], offset = 0): Promise<{ found: number; rows: AdminCompany[] }> {
    const r = await this.db.q<Row>(
      `SELECT t.id, t.name, ${PLAN_COLUMNS}, (SELECT count(*)::int FROM team_members m WHERE m.team_id = t.id) AS people, u.name AS owner_name, u.email AS owner_email, u.phone AS owner_phone,
         to_char(c.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS last_at, c.note AS last_note, count(*) OVER ()::int AS found
       FROM teams t JOIN users u ON u.id = t.owner_id LEFT JOIN LATERAL (SELECT created_at, note FROM plan_changes x WHERE x.team_id = t.id ORDER BY x.created_at DESC LIMIT 1) c ON true
       WHERE ${where} ORDER BY t.created_at DESC, t.id LIMIT ${PAGE} OFFSET ${offset}`, p);
    return { found: r[0]?.found ?? 0, rows: r.map((x) => ({ id: x.id, name: x.name, createdOn: x.created_on, paidUntil: x.paid_until, people: x.people, owner: { name: x.owner_name, email: x.owner_email, phone: x.owner_phone }, plan: planOf(x), last: x.last_at ? { at: x.last_at, note: x.last_note ?? "" } : null })) };
  }

  list(a: AuthInfo, q: string, page: number): Promise<AdminCompanies> {
    const like = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
    return this.as(a, async () => ({ rules: planRules(), ...(await this.rows("t.name ILIKE $1 OR u.email ILIKE $1 OR u.name ILIKE $1 OR u.phone ILIKE $1", [like], (page - 1) * PAGE)) }));
  }
  change(a: AuthInfo, id: string, b: PlanChange): Promise<AdminCompany> {
    return this.as(a, async () => {
      const t = await this.db.one<PlanRow>(`SELECT ${PLAN_COLUMNS} FROM teams t WHERE t.id = $1 FOR UPDATE`, [id]);
      if (!t) throw new NotFoundException("Company not found");
      const until = "months" in b ? planExtend(planRules(), { createdOn: t.created_on, paidUntil: t.paid_until }, istToday(), b.months) : b.until;
      await this.db.q("UPDATE teams SET paid_until = $2 WHERE id = $1", [id, until]);
      await this.db.q("INSERT INTO plan_changes (team_id, user_id, paid_before, paid_until, note) VALUES ($1, $2, $3, $4, $5)", [id, a.userId, t.paid_until, until, b.note]);
      return (await this.rows("t.id = $1", [id])).rows[0]!;
    });
  }
}

@Authed()
@Controller("admin")
export class AdminController {
  constructor(private readonly s: AdminService) {}
  @Get("companies") list(@Req() r: AuthedRequest, @Query("q") q = "", @Query("page") page = "1") { return this.s.list(r.auth, String(q).trim().slice(0, 100), Math.min(Math.max(Math.trunc(Number(page)) || 1, 1), 10_000)); }
  @Post("companies/:id/plan") @HttpCode(200) change(@Req() r: AuthedRequest, @Param("id", new ParseUUIDPipe()) id: string, @Body() b: unknown) { return this.s.change(r.auth, id, parse(PlanChangeSchema, b)); }
}
