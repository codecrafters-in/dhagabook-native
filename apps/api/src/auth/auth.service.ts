import { BadRequestException, ConflictException, HttpException, HttpStatus, Inject, Injectable, UnauthorizedException } from "@nestjs/common";
import type { DeletionPlan, SessionInfo, TokenPair } from "@dhagabook/shared";
import { CONFIG, type AppConfig } from "../config";
import { Db } from "../db/db.service";
import { DUMMY_HASH_PROMISE, hashPassword, randomOtp, randomToken, safeEqual, sha256, verifyPassword } from "./crypto";
import { MAILER, type Mailer } from "./mailer";
import { signAccess } from "./tokens";

type Purpose = "login" | "verify_email" | "reset_password";
const MAX_FAILED_LOGINS = 5;
const LOCK_MINUTES = 15;
const OTP_MINUTES = 10;
const OTP_MAX_ATTEMPTS = 5;
const OTP_MAX_PER_HOUR = 5;

interface UserRow { id: string; email: string; name: string; password_hash: string; email_verified_at: Date | null; failed_logins: number; locked_until: Date | null }

@Injectable()
export class AuthService {
  constructor(private readonly db: Db, @Inject(CONFIG) private readonly cfg: AppConfig, @Inject(MAILER) private readonly mailer: Mailer) {}

  // ---------- sessions ----------
  private async issue(userId: string, opts: { device?: string | undefined; familyId?: string; teamId?: string | null }): Promise<TokenPair> {
    const familyId = opts.familyId ?? crypto.randomUUID();
    const refreshToken = randomToken();
    await this.db.q(
      `INSERT INTO refresh_sessions (user_id, family_id, token_hash, device, active_team_id, expires_at)
       VALUES ($1, $2, $3, $4, $5, now() + make_interval(days => $6))`,
      [userId, familyId, sha256(refreshToken), opts.device ?? null, opts.teamId ?? null, this.cfg.refreshTtlDays],
    );
    return { accessToken: await signAccess(this.cfg.jwtSecret, { sub: userId, sid: familyId, tid: opts.teamId ?? null }, this.cfg.accessTtlSeconds), refreshToken, expiresIn: this.cfg.accessTtlSeconds };
  }

  async refresh(refreshToken: string): Promise<TokenPair> {
    // Revoking a stolen family must commit, so the outcome is returned and the error thrown after the transaction.
    const out = await this.db.system(async (): Promise<TokenPair | "invalid" | "reused" | "expired"> => {
      const row = await this.db.one<{ id: string; user_id: string; family_id: string; device: string | null; active_team_id: string | null; revoked: boolean; expired: boolean; fresh: boolean }>(
        "SELECT id, user_id, family_id, device, active_team_id, revoked_at IS NOT NULL AS revoked, expires_at < now() AS expired, coalesce(revoked_at > now() - interval '2 minutes', false) AS fresh FROM refresh_sessions WHERE token_hash = $1 FOR UPDATE",
        [sha256(refreshToken)]);
      if (!row) return "invalid";
      if (row.revoked && row.fresh && !row.expired) {
        // Two tabs (or a retry after a lost response) used the same token a moment apart: that is not theft, so keep the session going.
        return this.issue(row.user_id, { device: row.device ?? undefined, familyId: row.family_id, teamId: row.active_team_id });
      }
      if (row.revoked) {
        // A rotated token was presented again: assume theft and end the whole session family.
        await this.db.q("UPDATE refresh_sessions SET revoked_at = now() - interval '1 day' WHERE family_id = $1 AND revoked_at IS NULL", [row.family_id]); // back-dated, so the two-tab grace never revives a theft-revoked session
        return "reused";
      }
      if (row.expired) return "expired";
      await this.db.q("UPDATE refresh_sessions SET revoked_at = now() WHERE id = $1", [row.id]);
      return this.issue(row.user_id, { device: row.device ?? undefined, familyId: row.family_id, teamId: row.active_team_id });
    });
    if (out === "invalid") throw new UnauthorizedException("Invalid refresh token");
    if (out === "reused") throw new UnauthorizedException("Refresh token already used");
    if (out === "expired") throw new UnauthorizedException("Refresh token expired");
    return out;
  }

  logout(sid: string) {
    return this.db.system(async () => void (await this.db.q("UPDATE refresh_sessions SET revoked_at = now() WHERE family_id = $1 AND revoked_at IS NULL", [sid])));
  }
  /** The person changes their own password: the old one must be right; every other device is signed out, this one stays. */
  async changePassword(userId: string, sid: string, oldPassword: string, newPassword: string): Promise<void> {
    const hash = await hashPassword(newPassword);
    const ok = await this.db.system(async () => {
      const u = await this.db.one<{ password_hash: string }>("SELECT password_hash FROM users WHERE id = $1", [userId]);
      if (!u || !(await verifyPassword(u.password_hash, oldPassword))) return false;
      await this.db.q("UPDATE users SET password_hash = $2 WHERE id = $1", [userId, hash]);
      await this.db.q("UPDATE refresh_sessions SET revoked_at = now() - interval '1 day' WHERE user_id = $1 AND family_id <> $2 AND revoked_at IS NULL", [userId, sid]);
      return true;
    });
    if (!ok) throw new UnauthorizedException("Your current password is not right");
  }
  async profile(userId: string): Promise<{ name: string; phone: string; language: string; avatar: string | null }> {
    return this.db.system(async () => (await this.db.q<{ name: string; phone: string; language: string; avatar: string | null }>("SELECT name, phone, language, avatar FROM users WHERE id = $1", [userId]))[0] ?? { name: "", phone: "", language: "en", avatar: null });
  }
  /** Only the fields sent change; avatar null removes the photo. */
  updateProfile(userId: string, p: { name?: string; phone?: string; language?: string; avatar?: string | null }) {
    const setAvatar = p.avatar !== undefined;
    return this.db.system(async () => void (await this.db.q(
      "UPDATE users SET name = COALESCE($2, name), phone = COALESCE($3, phone), language = COALESCE($4, language), avatar = CASE WHEN $5::boolean THEN $6::text ELSE avatar END WHERE id = $1",
      [userId, p.name ?? null, p.phone ?? null, p.language ?? null, setAvatar, p.avatar ?? null])));
  }
  logoutAll(userId: string) {
    // Back-dated so the two-tab grace in refresh() never revives a device that was signed out on purpose.
    return this.db.system(async () => void (await this.db.q("UPDATE refresh_sessions SET revoked_at = now() - interval '1 day' WHERE user_id = $1 AND revoked_at IS NULL", [userId])));
  }
  /** Signs one device out (only the user's own sessions). */
  revokeSession(userId: string, familyId: string) {
    return this.db.system(async () => void (await this.db.q("UPDATE refresh_sessions SET revoked_at = now() WHERE user_id = $1 AND family_id = $2 AND revoked_at IS NULL", [userId, familyId])));
  }
  sessions(userId: string, currentSid: string): Promise<SessionInfo[]> {
    return this.db.system(async () => {
      const rows = await this.db.q<{ family_id: string; device: string | null; created_at: Date }>(
        `SELECT DISTINCT ON (family_id) family_id, device, created_at FROM refresh_sessions
         WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > now() ORDER BY family_id, created_at DESC`, [userId]);
      return rows.map((r) => ({ id: r.family_id, device: r.device, createdAt: r.created_at.toISOString(), current: r.family_id === currentSid }));
    });
  }

  /** Point the session at another team and mint an access token for it (membership is checked on every request). */
  async setActiveTeam(userId: string, sid: string, teamId: string | null): Promise<TokenPair> {
    await this.db.q("UPDATE refresh_sessions SET active_team_id = $1 WHERE family_id = $2 AND revoked_at IS NULL", [teamId, sid]);
    // New refresh token in the same family so the client holds a pair that matches the new team.
    await this.db.q("UPDATE refresh_sessions SET revoked_at = now() WHERE family_id = $1 AND revoked_at IS NULL", [sid]);
    const dev = await this.db.one<{ device: string | null }>("SELECT device FROM refresh_sessions WHERE family_id = $1 ORDER BY created_at DESC LIMIT 1", [sid]);
    return this.issue(userId, { familyId: sid, teamId, device: dev?.device ?? undefined });
  }

  // ---------- delete account ----------
  /** What deleting this account takes with it, shown before the person confirms. */
  deletionPlan(userId: string): Promise<DeletionPlan> {
    return this.db.tenant({ userId, teamId: null, email: null }, async () => {
      const all = await this.db.q<{ id: string; name: string; owned: boolean }>("SELECT t.id, t.name, t.owner_id = $1 AS owned FROM teams t WHERE t.owner_id = $1 OR t.id IN (SELECT team_id FROM team_members WHERE user_id = $1) ORDER BY t.name, t.id", [userId]);
      const owned: DeletionPlan["owned"] = [];
      for (const t of all.filter((x) => x.owned)) {
        await this.db.q("SELECT set_config('app.team_id', $1, true)", [t.id]);
        owned.push({ id: t.id, name: t.name, others: (await this.db.one<{ n: number }>("SELECT count(*)::int AS n FROM team_members WHERE team_id = $1 AND user_id <> $2", [t.id, userId]))!.n });
      }
      return { owned, joined: all.filter((x) => !x.owned).map(({ id, name }) => ({ id, name })) };
    });
  }

  /**
   * Deletes the companies this person owns with everything in them, takes them out of the others, and clears their personal
   * details. The users row itself stays, empty, because another company's records may say who made them. Cannot be undone.
   */
  async deleteAccount(userId: string, password: string): Promise<void> {
    const u = await this.db.system(() => this.db.one<{ email: string; password_hash: string }>("SELECT email, password_hash FROM users WHERE id = $1", [userId]));
    // 400, not 401: the session is fine, and a 401 would make the apps sign the person out.
    if (!u || !(await verifyPassword(u.password_hash, password))) throw new BadRequestException("That password is not right");
    const plan = await this.deletionPlan(userId), email = u.email.toLowerCase(), noPassword = await hashPassword(randomToken());
    await this.db.tenant({ userId, teamId: null, email: null }, async () => {
      // The person owns or belongs to each of these, so the transaction may act as that company for its own statements.
      const actAs = (id: string) => this.db.q("SELECT set_config('app.team_id', $1, true)", [id]);
      for (const t of plan.owned) {
        await actAs(t.id);
        if (!(await this.db.one("DELETE FROM teams WHERE id = $1 AND owner_id = $2 RETURNING id", [t.id, userId]))) throw new ConflictException("Your companies changed. Open this page again.");
      }
      for (const t of plan.joined) {
        await actAs(t.id);
        await this.db.q("UPDATE employees SET user_id = NULL WHERE team_id = $1 AND user_id = $2", [t.id, userId]); // the company keeps its employee record, without a login
        await this.db.q("DELETE FROM team_invites WHERE team_id = $1 AND lower(email) = $2", [t.id, email]);
        await this.db.q("DELETE FROM team_members WHERE team_id = $1 AND user_id = $2", [t.id, userId]);
      }
      await this.db.q("DELETE FROM refresh_sessions WHERE user_id = $1", [userId]);
      await this.db.q("DELETE FROM otp_codes WHERE lower(email) = $1", [email]);
      await this.db.q("DELETE FROM dev_mail WHERE lower(to_email) = $1", [email]);
      await this.db.q("DELETE FROM rate_hits WHERE starts_with(key, $1)", [`login:${email}|`]);
      await this.db.q("UPDATE users SET email = 'deleted-' || id || '@deleted.invalid', name = 'Deleted user', phone = '', avatar = NULL, password_hash = $2, email_verified_at = NULL WHERE id = $1", [userId, noPassword]);
    });
  }

  // ---------- sign up / login ----------
  async signUp(email: string, password: string, name: string): Promise<TokenPair> {
    const hash = await hashPassword(password);
    const { code, pair } = await this.db.system(async () => {
      const exists = await this.db.one("SELECT 1 FROM users WHERE lower(email) = $1", [email]);
      if (exists) throw new ConflictException("An account with this email already exists");
      const u = await this.db.one<{ id: string }>("INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3) RETURNING id", [email, name, hash]);
      return { code: await this.newOtp(email, "verify_email"), pair: await this.issue(u!.id, {}) };
    }).catch((e: unknown) => {
      if ((e as { code?: string }).code === "23505") throw new ConflictException("An account with this email already exists");
      throw e;
    });
    // The account is saved first. If the email cannot go out the person still gets in, and can ask for a new code later.
    if (code) await this.sendCode(email, code).catch((e: unknown) => console.error(`[mail] sign-up code not sent: ${e instanceof Error ? e.message : "unknown error"}`));
    return pair;
  }

  /**
   * Failed sign-ins are counted per (email, IP) in the shared rate_hits table, so a person who guesses another
   * user's email from a different network cannot lock the real owner out, and the counter holds across server instances.
   */
  async login(email: string, password: string, device?: string, ip = ""): Promise<TokenPair> {
    const user = await this.db.system(() => this.db.one<UserRow>("SELECT * FROM users WHERE lower(email) = $1", [email]));
    const hash = user?.password_hash ?? (await DUMMY_HASH_PROMISE);
    const key = `login:${email.toLowerCase()}|${ip}`;
    const bucket = Math.floor(Date.now() / (LOCK_MINUTES * 60_000));
    const fails = async () => (await this.db.pool.query<{ n: number }>("SELECT coalesce(sum(n), 0)::int AS n FROM rate_hits WHERE key = $1 AND bucket = $2", [key, bucket])).rows[0]?.n ?? 0;
    if ((await fails()) >= MAX_FAILED_LOGINS) throw new HttpException("Too many failed sign-ins from this network. Try again later.", HttpStatus.TOO_MANY_REQUESTS);
    const ok = await verifyPassword(hash, password);
    if (!user || !ok) {
      await this.db.pool.query("INSERT INTO rate_hits (key, bucket, n) VALUES ($1, $2, 1) ON CONFLICT (key, bucket) DO UPDATE SET n = rate_hits.n + 1", [key, bucket]);
      throw new UnauthorizedException("Wrong email or password");
    }
    await this.db.pool.query("DELETE FROM rate_hits WHERE key = $1", [key]);
    return this.db.system(async () => {
      await this.db.q("UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = $1", [user.id]);
      return this.issue(user.id, { device });
    });
  }

  // ---------- one-time codes ----------
  /** Saves a new code and returns it, or null when this email has had too many in the last hour. */
  private async newOtp(email: string, purpose: Purpose): Promise<string | null> {
    const recent = await this.db.one<{ n: string }>("SELECT count(*) AS n FROM otp_codes WHERE lower(email) = $1 AND created_at > now() - interval '1 hour'", [email]);
    if (Number(recent?.n ?? 0) >= OTP_MAX_PER_HOUR) return null; // silently stop: no enumeration, no spam
    await this.db.q("UPDATE otp_codes SET used_at = now() WHERE lower(email) = $1 AND purpose = $2 AND used_at IS NULL", [email, purpose]);
    const code = randomOtp();
    await this.db.q("INSERT INTO otp_codes (email, purpose, code_hash, expires_at) VALUES ($1, $2, $3, now() + make_interval(mins => $4))", [email, purpose, sha256(code), OTP_MINUTES]);
    return code;
  }
  private async sendCode(email: string, code: string): Promise<void> {
    await this.mailer.send({ to: email, subject: "Your Dhagabook code", text: `Your code is ${code}. It expires in ${OTP_MINUTES} minutes. If you did not ask for it, ignore this message.` });
  }
  private async createOtp(email: string, purpose: Purpose): Promise<void> {
    const code = await this.newOtp(email, purpose);
    if (code) await this.sendCode(email, code);
  }

  /** Always resolves, whether or not the email has an account. */
  async requestOtp(email: string, purpose: "login" | "reset_password"): Promise<void> {
    await this.db.system(async () => {
      const u = await this.db.one("SELECT 1 FROM users WHERE lower(email) = $1", [email]);
      if (u) await this.createOtp(email, purpose);
    });
  }

  /** Verifies and consumes a code. Wrong guesses count; five wrong guesses kill the code. */
  private async consumeOtp(email: string, purpose: Purpose, code: string): Promise<boolean> {
    const row = await this.db.one<{ id: string; code_hash: string; attempts: number }>(
      `SELECT id, code_hash, attempts FROM otp_codes WHERE lower(email) = $1 AND purpose = $2 AND used_at IS NULL AND expires_at > now()
       ORDER BY created_at DESC LIMIT 1 FOR UPDATE`, [email, purpose]);
    if (!row || row.attempts >= OTP_MAX_ATTEMPTS) return false;
    if (!safeEqual(row.code_hash, sha256(code))) {
      await this.db.q("UPDATE otp_codes SET attempts = attempts + 1 WHERE id = $1", [row.id]);
      return false;
    }
    await this.db.q("UPDATE otp_codes SET used_at = now() WHERE id = $1", [row.id]);
    return true;
  }

  async verifyOtpLogin(email: string, code: string, device?: string): Promise<TokenPair> {
    // Wrong-guess counting must commit even when we reject, so verification is its own transaction.
    const user = await this.db.system(async () => {
      const ok = await this.consumeOtp(email, "login", code);
      if (!ok) return null;
      const u = await this.db.one<{ id: string }>("UPDATE users SET email_verified_at = COALESCE(email_verified_at, now()), failed_logins = 0, locked_until = NULL WHERE lower(email) = $1 RETURNING id", [email]);
      return u ?? null;
    });
    if (!user) throw new UnauthorizedException("Invalid or expired code");
    return this.db.system(() => this.issue(user.id, { device }));
  }

  async verifyEmail(email: string, code: string): Promise<void> {
    const ok = await this.db.system(async () => {
      if (!(await this.consumeOtp(email, "verify_email", code))) return false;
      await this.db.q("UPDATE users SET email_verified_at = COALESCE(email_verified_at, now()) WHERE lower(email) = $1", [email]);
      return true;
    });
    if (!ok) throw new UnauthorizedException("Invalid or expired code");
  }

  async resendVerification(userId: string): Promise<void> {
    await this.db.system(async () => {
      const u = await this.db.one<{ email: string; email_verified_at: Date | null }>("SELECT email, email_verified_at FROM users WHERE id = $1", [userId]);
      if (u && !u.email_verified_at) await this.createOtp(u.email.toLowerCase(), "verify_email");
    });
  }

  async resetPassword(email: string, code: string, newPassword: string): Promise<void> {
    const hash = await hashPassword(newPassword);
    const ok = await this.db.system(async () => {
      if (!(await this.consumeOtp(email, "reset_password", code))) return false;
      const u = await this.db.one<{ id: string }>(
        "UPDATE users SET password_hash = $2, failed_logins = 0, locked_until = NULL, email_verified_at = COALESCE(email_verified_at, now()) WHERE lower(email) = $1 RETURNING id", [email, hash]);
      if (u) await this.db.q("UPDATE refresh_sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL", [u.id]);
      return true;
    });
    if (!ok) throw new UnauthorizedException("Invalid or expired code");
  }
}
