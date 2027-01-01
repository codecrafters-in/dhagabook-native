import { type CallHandler, type ExecutionContext, ForbiddenException, HttpException, HttpStatus, Injectable, type NestInterceptor, NotFoundException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { can, PLAN_ENDED } from "@dhagabook/shared";
import { from, lastValueFrom, type Observable } from "rxjs";
import type { AuthedRequest } from "../auth/auth.guard";
import { Db, TeamAccessError } from "../db/db.service";
import { onceWithin } from "./dedupe";
import { WhatsappAutomationService } from "../whatsapp/automation.service";
import { ACTIVE_TEAM_PARAM, CAN, REQUIRE_CH } from "./permissions";

/** Plain "create something" routes, where the same body twice in a few seconds is a double tap. Anything with sub-routes, stock moves, imports and photos is left alone. */
const DEDUPE_CREATE = /\/teams\/[^/]+\/(parties|products|employees|leads|purchase\/orders|sales\/docs|sales\/drafts|purchase\/drafts|masters\/[a-z-]+|pricelists|job-work|bom|production-plan|sales\/credit-notes|bundles|transporters|agents)\/?(\?.*)?$/;
/** Writes after which the automatic WhatsApp messages are run at once. */
const SEND_NOW = /\/teams\/[^/]+\/(sales\/invoices|payments|sales\/drafts\/[^/]+\/confirm)\/?(\?.*)?$/;
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Routes that are not worth logging: reading-style POSTs, the log itself, high-volume device calls. */
const SKIP_LOG = /^(audit|punch|attendance\/punch|notifications|whatsapp\/inbox|search)/;

/** POSTs that only read, so they work after a plan has ended. */
const READS = /\/teams\/[^/]+\/(reports\/gstr2b-match|work-places\/find)\/?(\?.*)?$/;

/** Runs the whole request inside one RLS transaction: commit on success, roll back on any error. */
@Injectable()
export class TenantInterceptor implements NestInterceptor {
  constructor(private readonly db: Db, private readonly reflector: Reflector, private readonly auto: WhatsappAutomationService) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const a = req.auth;
    // Routes under /teams/:tid/... only work for the active team; any other team id looks like it does not exist.
    const tid = (req.params as Record<string, string> | undefined)?.[ACTIVE_TEAM_PARAM];
    if (tid !== undefined && tid !== a.teamId) throw new NotFoundException("Team not found");
    const need = this.reflector.get<{ module: Parameters<typeof can>[1]; action: Parameters<typeof can>[2] } | undefined>(CAN, ctx.getHandler());
    const ch = this.reflector.get<"access" | "manager" | undefined>(REQUIRE_CH, ctx.getHandler());
    return from(
      this.db.tenant({ userId: a.userId, teamId: a.teamId, email: a.verified ? a.email : null }, async (info) => {
        req.auth.role = info.role; req.auth.may = info.may;
        req.auth.ch = info.ch; req.auth.chManager = info.chManager;
        if (ch && !(ch === "manager" ? info.chManager : info.ch)) throw new NotFoundException();
        if (need && !can(info.may, need.module, need.action)) throw new ForbiddenException("You do not have permission to do this");
        // A plan that has ended stops new and changed records only; everything can still be opened, printed and exported.
        if (info.locked && tid !== undefined && !SAFE_METHODS.has(req.method) && !READS.test(req.url ?? "")) throw new HttpException(PLAN_ENDED, HttpStatus.PAYMENT_REQUIRED);
        // A double tap on Save: the same create request (same person, route and body) twice within a few seconds is refused. Requests with an Idempotency-Key already have their own guard.
        if (process.env.NODE_ENV !== "test" && tid !== undefined && req.method === "POST" && !req.headers["idempotency-key"] && DEDUPE_CREATE.test(req.url ?? "")) await onceWithin(this.db, a.userId, `${req.method} ${req.url}`, req.body, 4);
        const out = await lastValueFrom(next.handle());
        // Every successful write under /teams/:tid is noted in the activity log (who, what, which record), in the same transaction as the change, unless the handler already wrote its own, more specific entry.
        if (tid !== undefined && a.teamId && !SAFE_METHODS.has(req.method)) {
          const seg = (req.url ?? "").split("?")[0]!.split("/").filter(Boolean), path = seg.slice(seg.indexOf("teams") + 2);
          if (path.length && !SKIP_LOG.test(path.join("/"))) {
            const ids = path.filter((x) => UUID.test(x)), words = path.filter((x) => !UUID.test(x)).join("/");
            const act = req.method === "POST" ? "Added or ran" : req.method === "DELETE" ? "Deleted" : "Changed";
            await this.db.q("INSERT INTO audit_log (team_id, user_id, book, action, entity, entity_id, detail) SELECT $1,$2,'gst',$3,$4,$5,$6 WHERE NOT EXISTS (SELECT 1 FROM audit_log WHERE xmin::text = (txid_current() % 4294967296)::text)", [a.teamId, a.userId, act, words.slice(0, 80), ids[0] ?? "", `${req.method} /${path.join("/")}`.slice(0, 300)]);
          }
        }
        return out;
      }).then(async (res) => {
        // A new invoice or receipt is messaged right away (once the change is saved), not at the next daily run. Failures here never affect the sale.
        if (tid !== undefined && req.method === "POST" && a.teamId && SEND_NOW.test(req.url ?? "")) {
          try { await this.db.scoped({ "app.team_id": a.teamId }, async () => { if (await this.auto.hasRules()) await this.auto.run(); }); } catch { /* the daily run will pick it up */ }
        }
        return res;
      }).catch((e: unknown) => {
        if (e instanceof TeamAccessError) throw new ForbiddenException("You no longer have access to this team");
        throw e;
      }),
    );
  }
}
