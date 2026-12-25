import { Controller, Get, Injectable, Query } from "@nestjs/common";
import { TeamScoped } from "../auth/auth.guard";
import { Can } from "../common/permissions";
import { TenantResource } from "../common/tenant-resource";
import { Db } from "../db/db.service";

export interface AuditRow { id: string; action: string; entity: string; entityId: string; detail: string; book: "gst" | "ch"; at: string; who: string | null }

@Injectable()
export class AuditService {
  constructor(private readonly db: Db) {}
  log(teamId: string, userId: string | null, action: string, entity: string, entityId: string, detail = "", book: "gst" | "ch" = "gst"): Promise<unknown> {
    return this.db.q("INSERT INTO audit_log (team_id, user_id, book, action, entity, entity_id, detail) VALUES ($1,$2,$3,$4,$5,$6,$7)", [teamId, userId, book, action, entity, entityId, detail.slice(0, 300)]);
  }
  list(limit: number, entityId?: string, f: { from?: string; to?: string; who?: string; q?: string } = {}): Promise<AuditRow[]> {
    return this.db.q<AuditRow>(
      `SELECT a.id, a.action, a.entity, a.entity_id AS "entityId", a.detail, a.book, to_char(a.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS at,
              (SELECT u.email FROM users u WHERE u.id = a.user_id) AS who FROM audit_log a WHERE ($1::text IS NULL OR a.entity_id = $1::text)
              AND ($2::date IS NULL OR a.created_at >= ($2::date::text || ' 00:00:00+05:30')::timestamptz) AND ($3::date IS NULL OR a.created_at < (($3::date + 1)::text || ' 00:00:00+05:30')::timestamptz)
              AND ($4::text IS NULL OR EXISTS (SELECT 1 FROM users u WHERE u.id = a.user_id AND u.email = $4::text))
              AND ($5::text IS NULL OR (a.entity || ' ' || a.action || ' ' || a.detail) ILIKE '%' || $5::text || '%') ORDER BY a.created_at DESC, a.id DESC LIMIT ${limit}`, [entityId ?? null, f.from ?? null, f.to ?? null, f.who ?? null, f.q ?? null]);
  }
}

@Controller("teams/:tid")
@TeamScoped()
export class AuditController {
  constructor(private readonly audit: AuditService) {}
  @TenantResource() @Can("settings", "view") @Get("audit") list(@Query("limit") l?: string, @Query("entityId") e?: string, @Query("from") from?: string, @Query("to") to?: string, @Query("who") who?: string, @Query("q") q?: string) {
    const day = (x?: string) => (x && /^\d{4}-\d{2}-\d{2}$/.test(x) ? x : undefined);
    return this.audit.list(Math.min(500, Math.max(1, Number(l) || 50)), e && /^[0-9a-f-]{36}$/i.test(e) ? e : undefined, { from: day(from), to: day(to), who: who?.slice(0, 120) || undefined, q: q?.slice(0, 60) || undefined });
  }
}
