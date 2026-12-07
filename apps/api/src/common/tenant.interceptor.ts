import { type CallHandler, type ExecutionContext, ForbiddenException, Injectable, type NestInterceptor } from "@nestjs/common";
import { from, lastValueFrom, type Observable } from "rxjs";
import type { AuthedRequest } from "../auth/auth.guard";
import { Db, TeamAccessError } from "../db/db.service";

/** Runs the whole request inside one RLS transaction: commit on success, roll back on any error. */
@Injectable()
export class TenantInterceptor implements NestInterceptor {
  constructor(private readonly db: Db) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const a = req.auth;
    return from(
      this.db.tenant({ userId: a.userId, teamId: a.teamId, email: a.verified ? a.email : null }, async (info) => {
        req.auth.role = info.role;
        return lastValueFrom(next.handle());
      }).catch((e: unknown) => {
        if (e instanceof TeamAccessError) throw new ForbiddenException("You no longer have access to this team");
        throw e;
      }),
    );
  }
}
