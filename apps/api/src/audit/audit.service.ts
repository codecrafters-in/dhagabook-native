import { Controller, Get, Injectable, Query } from "@nestjs/common";
import { TeamScoped } from "../auth/auth.guard";
import { Can } from "../common/permissions";
import { TenantResource } from "../common/tenant-resource";
import { Db } from "../db/db.service";

export interface AuditRow { id: string; action: string; entity: string; entityId: string; detail: string; book: "gst" | "ch"; at: string; who: string | null }

@Injectable()
export class AuditService {
  constructor(private readonly db: Db) {}
  log(teamId: string, userId: string, action: string, entity: string, entityId: string, detail = "", book: "gst" | "ch" = "gst"): Promise<unknown> {
    return this.db.q("INSERT INTO audit_log (team_id, user_id, book, action, entity, entity_id, detail) VALUES ($1,$2,$3,$4,$5,$6,$7)", [teamId, userId, book, action, entity, entityId, detail.slice(0, 300)]);
  }
  list(limit: number, entityId?: string): Promise<AuditRow[]> {
    return this.db.q<AuditRow>(
      `SELECT a.id, a.action, a.entity, a.entity_id AS "entityId", a.detail, a.book, to_char(a.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS at,
              (SELECT u.email FROM users u WHERE u.id = a.user_id) AS who FROM audit_log a WHERE ($1::text IS NULL OR a.entity_id = $1::text) ORDER BY a.created_at DESC, a.id DESC LIMIT ${limit}`, [entityId ?? null]);
  }
}

@Controller("teams/:tid")
@TeamScoped()
export class AuditController {
  constructor(private readonly audit: AuditService) {}
  @TenantResource() @Can("settings", "view") @Get("audit") list(@Query("limit") l?: string, @Query("entityId") e?: string) { return this.audit.list(Math.min(200, Math.max(1, Number(l) || 50)), e && /^[0-9a-f-]{36}$/i.test(e) ? e : undefined); }
}
