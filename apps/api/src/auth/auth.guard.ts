import { type CanActivate, type ExecutionContext, Inject, Injectable, UnauthorizedException, applyDecorators, UseGuards, UseInterceptors } from "@nestjs/common";
import type { RoleAccess } from "@dhagabook/shared";
import type { FastifyRequest } from "fastify";
import { CONFIG, type AppConfig } from "../config";
import { Db } from "../db/db.service";
import { TenantInterceptor } from "../common/tenant.interceptor";
import { verifyAccess } from "./tokens";

export interface AuthInfo { userId: string; sid: string; teamId: string | null; email: string | null; verified: boolean; role: string | null; /** What `can` is asked with; see TenantInfo. */ may?: string | RoleAccess | null; ch?: boolean; chManager?: boolean }
export type AuthedRequest = FastifyRequest & { auth: AuthInfo };

/** Checks the bearer token AND that its session is still active (so logout takes effect immediately). */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly db: Db, @Inject(CONFIG) private readonly cfg: AppConfig) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const header = req.headers.authorization;
    const token = header?.startsWith("Bearer ") ? header.slice(7) : null;
    const claims = token ? await verifyAccess(this.cfg.jwtSecret, token) : null;
    if (!claims) throw new UnauthorizedException("Sign in required");
    const row = await this.db.system(() => this.db.one<{ email: string; email_verified_at: Date | null }>(
      `SELECT u.email, u.email_verified_at FROM users u
       WHERE u.id = $1 AND EXISTS (SELECT 1 FROM refresh_sessions s WHERE s.family_id = $2 AND s.user_id = u.id AND s.revoked_at IS NULL AND s.expires_at > now())`,
      [claims.sub, claims.sid]));
    if (!row) throw new UnauthorizedException("Session ended");
    req.auth = { userId: claims.sub, sid: claims.sid, teamId: claims.tid, email: row.email.toLowerCase(), verified: row.email_verified_at !== null, role: null };
    return true;
  }
}

/** Signed in only (identity tables, no team data). */
export const Authed = () => applyDecorators(UseGuards(AuthGuard));
/** Signed in and inside a row-level-security transaction for the active team. */
export const TeamScoped = () => applyDecorators(UseGuards(AuthGuard), UseInterceptors(TenantInterceptor));
