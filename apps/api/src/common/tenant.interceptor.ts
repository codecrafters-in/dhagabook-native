import { type CallHandler, type ExecutionContext, ForbiddenException, Injectable, type NestInterceptor, NotFoundException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { can } from "@dhagabook/shared";
import { from, lastValueFrom, type Observable } from "rxjs";
import type { AuthedRequest } from "../auth/auth.guard";
import { Db, TeamAccessError } from "../db/db.service";
import { ACTIVE_TEAM_PARAM, CAN, REQUIRE_CH } from "./permissions";

/** Runs the whole request inside one RLS transaction: commit on success, roll back on any error. */
@Injectable()
export class TenantInterceptor implements NestInterceptor {
  constructor(private readonly db: Db, private readonly reflector: Reflector) {}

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
        req.auth.role = info.role;
        req.auth.ch = info.ch; req.auth.chManager = info.chManager;
        if (ch && !(ch === "manager" ? info.chManager : info.ch)) throw new NotFoundException();
        if (need && !can(info.role, need.module, need.action)) throw new ForbiddenException("You do not have permission to do this");
        return lastValueFrom(next.handle());
      }).catch((e: unknown) => {
        if (e instanceof TeamAccessError) throw new ForbiddenException("You no longer have access to this team");
        throw e;
      }),
    );
  }
}
