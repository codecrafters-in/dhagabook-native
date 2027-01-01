import { ConflictException, ForbiddenException, GoneException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { GST_STATES, roleTitle, type CreateTeam, type BooksState, type MemberInfo, PendingInvite, TeamSummary, TokenPair } from "@dhagabook/shared";
import { AuthService } from "../auth/auth.service";
import { hashPassword, randomToken, sha256, verifyPassword } from "../auth/crypto";
import { MAILER, type Mailer } from "../auth/mailer";
import { Db } from "../db/db.service";
import type { AuthInfo } from "../auth/auth.guard";
import { cashBookOn } from "../common/env";
import { storedRole } from "../settings/roles.service";
import { PLAN_COLUMNS, planOf, type PlanRow } from "../plan/rules";
import { seedTeam } from "../settings/seed";

const INVITE_DAYS = 7;

/** The plan is added only when there is something to say, so a company with time left gets the same answer as before. */
function withPlan({ created_on, paid_until, ...t }: TeamSummary & PlanRow): TeamSummary {
  const plan = planOf({ created_on, paid_until });
  return plan.stage === "ok" ? t : { ...t, plan };
}

@Injectable()
export class TeamsService {
  constructor(private readonly db: Db, private readonly auth: AuthService, @Inject(MAILER) private readonly mailer: Mailer) {}

  private book = () => (cashBookOn() ? "t.ch_enabled" : "false");

  private requireActive(a: AuthInfo, teamId: string) {
    // Team data is only reachable through the active team; anything else looks like it does not exist.
    if (a.teamId !== teamId) throw new NotFoundException("Team not found");
  }
  private requireManager(a: AuthInfo) {
    if (a.role !== "owner" && a.role !== "manager") throw new ForbiddenException("Only owners and managers can do this");
  }

  async create(a: AuthInfo, b: CreateTeam): Promise<TokenPair & { team: TeamSummary }> {
    const name = b.name;
    const t = await this.db.one<{ id: string }>("INSERT INTO teams (name, owner_id) VALUES ($1, $2) RETURNING id", [name, a.userId]);
    await this.db.q("INSERT INTO team_members (team_id, user_id, role, last_used_at) VALUES ($1, $2, 'owner', clock_timestamp())", [t!.id, a.userId]);
    // The creator is now a member, so the transaction may act as this team: copy the starting template into it.
    await this.db.q("SELECT set_config('app.team_id', $1, true), set_config('app.ch', 'on', true)", [t!.id]);
    await seedTeam(this.db, t!.id);
    // The business details from the setup step: the legal name is the business name; the state comes from the GSTIN when there is one.
    const state = (b.gstin && GST_STATES[b.gstin.slice(0, 2)]) || b.state;
    await this.db.q("UPDATE team_company SET legal_name = $2, gstin = $3, state = $4, city = $5, phone = $6 WHERE team_id = $1", [t!.id, name, b.gstin, state, b.city, b.phone]);
    const tokens = await this.auth.setActiveTeam(a.userId, a.sid, t!.id);
    // A new company starts with the CH (second) book off; the owner can switch it on in Settings.
    return { ...tokens, team: { id: t!.id, name, role: "owner", ch: false, chManager: false } };
  }

  async list(a: AuthInfo): Promise<TeamSummary[]> {
    return (await this.db.q<TeamSummary & PlanRow>(`SELECT t.id, t.name, ${PLAN_COLUMNS}, m.role, r.name AS "roleName", r.access, EXISTS (SELECT 1 FROM employees e WHERE e.team_id = m.team_id AND e.user_id = m.user_id AND e.active) AS punches, (${this.book()} AND (m.role = 'owner' OR m.ch_access OR m.ch_manager)) AS ch, (${this.book()} AND (m.role = 'owner' OR m.ch_manager)) AS "chManager" FROM team_members m JOIN teams t ON t.id = m.team_id LEFT JOIN team_roles r ON r.team_id = m.team_id AND r.id = m.role_id WHERE m.user_id = $1 ORDER BY m.last_used_at DESC NULLS LAST, m.created_at DESC, t.name`, [a.userId])).map(withPlan);
  }

  async get(a: AuthInfo, id: string): Promise<TeamSummary> {
    const t = await this.db.one<TeamSummary & PlanRow>(`SELECT t.id, t.name, ${PLAN_COLUMNS}, m.role, r.name AS "roleName", r.access, EXISTS (SELECT 1 FROM employees e WHERE e.team_id = m.team_id AND e.user_id = m.user_id AND e.active) AS punches, (${this.book()} AND (m.role = 'owner' OR m.ch_access OR m.ch_manager)) AS ch, (${this.book()} AND (m.role = 'owner' OR m.ch_manager)) AS "chManager" FROM teams t JOIN team_members m ON m.team_id = t.id AND m.user_id = $2 LEFT JOIN team_roles r ON r.team_id = m.team_id AND r.id = m.role_id WHERE t.id = $1`, [id, a.userId]);
    if (!t) throw new NotFoundException("Team not found");
    return withPlan(t);
  }

  /** Owner only: show or hide the CH (second) book for the whole team. Hidden rows stay in the database. */
  /**
   * Switch the CH book, or set or change the code that guards it. Once a code exists, every change needs it. A wrong code is answered with an
   * error field (not an exception), so the failed-try counter is saved and 5 wrong tries lock it for 15 minutes.
   */
  async switchBooks(a: AuthInfo, id: string, b: { chEnabled?: boolean; code?: string; newCode?: string }): Promise<BooksState> {
    const t = await this.get(a, id);
    if (!cashBookOn()) throw new NotFoundException();
    if (t.role !== "owner") throw new ForbiddenException("Only the owner can change this");
    const c = await this.db.one<{ ch_enabled: boolean; ch_code_hash: string | null; locked: boolean }>("SELECT ch_enabled, ch_code_hash, coalesce(ch_code_locked_until > now(), false) AS locked FROM teams WHERE id = $1", [id]);
    if (!c) throw new NotFoundException();
    const state = (e?: string): BooksState => ({ chEnabled: c.ch_enabled, hasCode: !!c.ch_code_hash, ...(e ? { error: e } : {}) });
    if (c.ch_code_hash) {
      if (c.locked) return state("Too many wrong codes. Try again in 15 minutes.");
      if (!b.code || !(await verifyPassword(c.ch_code_hash, b.code))) {
        await this.db.q("UPDATE teams SET ch_code_failed = ch_code_failed + 1, ch_code_locked_until = CASE WHEN ch_code_failed + 1 >= 5 THEN now() + interval '15 minutes' ELSE ch_code_locked_until END WHERE id = $1", [id]);
        return state("Wrong code.");
      }
    }
    const hash = b.newCode ? await hashPassword(b.newCode) : c.ch_code_hash;
    const on = b.chEnabled ?? c.ch_enabled;
    await this.db.q("UPDATE teams SET ch_enabled = $2, ch_code_hash = $3, ch_code_failed = 0, ch_code_locked_until = NULL WHERE id = $1", [id, on, hash]);
    return { chEnabled: on, hasCode: !!hash };
  }

  async books(a: AuthInfo, id: string): Promise<BooksState> {
    await this.get(a, id);
    const r = await this.db.one<{ c: boolean; h: boolean }>("SELECT ch_enabled AS c, ch_code_hash IS NOT NULL AS h FROM teams WHERE id = $1", [id]);
    return cashBookOn() ? { chEnabled: !!r?.c, hasCode: !!r?.h } : { chEnabled: false, hasCode: false, locked: true };
  }

  async switchTo(a: AuthInfo, id: string): Promise<TokenPair> {
    await this.get(a, id);
    // The membership was just checked, so this request may act as that team for the one update (same as create()).
    await this.db.q("SELECT set_config('app.team_id', $1, true)", [id]);
    await this.db.q("UPDATE team_members SET last_used_at = clock_timestamp() WHERE team_id = $1 AND user_id = $2", [id, a.userId]);
    return this.auth.setActiveTeam(a.userId, a.sid, id);
  }

  async members(a: AuthInfo, id: string): Promise<MemberInfo[]> {
    this.requireActive(a, id);
    const canSeeEmail = a.role === "owner" || a.role === "manager"; // staff see names only
    return this.db.q<MemberInfo>(
      `SELECT u.id AS "userId", u.name, CASE WHEN $2 THEN u.email ELSE '' END AS email, coalesce(m.role_id::text, m.role) AS role, (SELECT r.name FROM team_roles r WHERE r.team_id = m.team_id AND r.id = m.role_id) AS "roleName", ($3 AND (m.role = 'owner' OR m.ch_access OR m.ch_manager)) AS "chAccess", ($3 AND (m.role = 'owner' OR m.ch_manager)) AS "chManager" FROM team_members m JOIN users u ON u.id = m.user_id WHERE m.team_id = $1 ORDER BY u.name`, [id, canSeeEmail, cashBookOn()]);
  }

  /** Invites that were sent and not yet accepted or expired. */
  async pendingInvites(a: AuthInfo, id: string): Promise<PendingInvite[]> {
    this.requireActive(a, id); this.requireManager(a);
    return this.db.q<PendingInvite>(`SELECT id, email, coalesce(role_id::text, role) AS role, to_char(expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "expiresAt" FROM team_invites WHERE team_id = $1 AND accepted_at IS NULL AND expires_at > now() ORDER BY created_at DESC`, [id]);
  }

  async revokeInvite(a: AuthInfo, id: string, inviteId: string): Promise<void> {
    this.requireActive(a, id); this.requireManager(a);
    const r = await this.db.one<{ id: string }>("DELETE FROM team_invites WHERE id = $1 AND team_id = $2 AND accepted_at IS NULL RETURNING id", [inviteId, id]);
    if (!r) throw new NotFoundException("Invite not found");
  }

  async invite(a: AuthInfo, id: string, email: string, role: string): Promise<{ id: string; link: string; mailed: boolean }> {
    this.requireActive(a, id);
    this.requireManager(a);
    const already = await this.db.one("SELECT 1 FROM team_members m JOIN users u ON u.id = m.user_id WHERE m.team_id = $1 AND lower(u.email) = $2", [id, email]);
    if (already) throw new ConflictException("Already a member");
    const token = randomToken(), to = await storedRole(this.db, role);
    const inv = await this.db.one<{ id: string }>(
      "INSERT INTO team_invites (team_id, email, role, token_hash, invited_by, expires_at, role_id) VALUES ($1, $2, $3, $4, $5, now() + make_interval(days => $6), $7) RETURNING id",
      [id, email, to.role, sha256(token), a.userId, INVITE_DAYS, to.roleId]);
    const team = await this.db.one<{ name: string }>("SELECT name FROM teams WHERE id = $1", [id]);
    const link = `${process.env.APP_URL ?? "http://localhost:3000"}/invite?token=${token}`;
    // The invite exists either way. If the email cannot go out, the caller gets the link to share by hand.
    let mailed: boolean;
    try { await this.mailer.send({ to: email, subject: `Join ${team?.name ?? "a team"} on Dhagabook`, text: `You were invited to join ${team?.name ?? "a team"} as ${await this.titleOf(to)}. Accept: ${link}` }); mailed = this.mailer.delivers; } catch { mailed = false; }
    return { id: inv!.id, link, mailed };
  }

  private async titleOf(x: { role: string; roleId: string | null }): Promise<string> {
    return roleTitle(x.role, x.roleId ? (await this.db.one<{ name: string }>("SELECT name FROM team_roles WHERE id = $1", [x.roleId]))?.name : null);
  }

  /** Owner only: change a member's role and CH rights. CH Manager implies CH access. The owner's own row cannot change. */
  async updateMember(a: AuthInfo, userId: string, p: { role?: string; chAccess?: boolean; chManager?: boolean }): Promise<MemberInfo> {
    if (a.role !== "owner") throw new ForbiddenException("Only the owner can change roles");
    if (!cashBookOn() && (p.chAccess || p.chManager)) throw new NotFoundException();
    const m = await this.db.one<{ role: string }>("SELECT role FROM team_members WHERE team_id = $1 AND user_id = $2", [a.teamId, userId]);
    if (!m) throw new NotFoundException("Member not found");
    if (m.role === "owner") throw new ForbiddenException("The owner's role cannot be changed");
    // CH manager implies CH access: granting manager grants access, and removing access also removes manager.
    const chManager = p.chManager ?? (p.chAccess === false ? false : undefined);
    const chAccess = chManager ? true : p.chAccess;
    const to = p.role ? await storedRole(this.db, p.role) : null;
    await this.db.q(
      "UPDATE team_members SET role = coalesce($3, role), role_id = CASE WHEN $3::text IS NULL THEN role_id ELSE $6::uuid END, ch_access = coalesce($4, ch_access), ch_manager = coalesce($5, ch_manager) WHERE team_id = $1 AND user_id = $2",
      [a.teamId, userId, to?.role ?? null, chAccess ?? null, chManager ?? null, to?.roleId ?? null]);
    const list = await this.members(a, a.teamId!);
    return list.find((x) => x.userId === userId)!;
  }

  async removeMember(a: AuthInfo, id: string, userId: string): Promise<void> {
    this.requireActive(a, id);
    this.requireManager(a);
    const target = await this.db.one<{ role: string }>("SELECT role FROM team_members WHERE team_id = $1 AND user_id = $2", [id, userId]);
    if (!target) throw new NotFoundException("Member not found");
    if (target.role === "owner") throw new ForbiddenException("The owner cannot be removed");
    await this.db.q("UPDATE employees SET user_id = NULL WHERE team_id = $1 AND user_id = $2", [id, userId]); // their employee record stays, without a login
    await this.db.q("DELETE FROM team_members WHERE team_id = $1 AND user_id = $2", [id, userId]);
  }

  async leave(a: AuthInfo, id: string): Promise<void> {
    const me = await this.db.one<{ role: string }>("SELECT role FROM team_members WHERE team_id = $1 AND user_id = $2", [id, a.userId]);
    if (!me) throw new NotFoundException("Team not found");
    if (me.role === "owner") throw new ConflictException("The owner cannot leave the team");
    await this.db.q("UPDATE employees SET user_id = NULL WHERE team_id = $1 AND user_id = $2", [id, a.userId]); // their employee record stays, without a login
    await this.db.q("DELETE FROM team_members WHERE team_id = $1 AND user_id = $2", [id, a.userId]);
    if (a.teamId === id) await this.auth.setActiveTeam(a.userId, a.sid, null);
  }

  /** Needs a verified email: the invite is addressed to an email, and only its verified owner may use it. */
  async acceptInvite(a: AuthInfo, token: string): Promise<TokenPair> {
    if (!a.verified) throw new ForbiddenException("Verify your email first");
    const inv = await this.db.one<{ id: string; team_id: string; role: string; role_id: string | null; expired: boolean; accepted: boolean }>(
      "SELECT id, team_id, role, role_id, expires_at < now() AS expired, accepted_at IS NOT NULL AS accepted FROM team_invites WHERE token_hash = $1", [sha256(token)]);
    if (!inv) throw new NotFoundException("Invite not found"); // not addressed to this verified email, or no such invite
    if (inv.accepted || inv.expired) throw new GoneException("This invite is no longer valid");
    await this.db.q("INSERT INTO team_members (team_id, user_id, role, role_id) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING", [inv.team_id, a.userId, inv.role, inv.role_id]);
    await this.db.q("UPDATE team_invites SET accepted_at = now() WHERE id = $1", [inv.id]);
    return this.auth.setActiveTeam(a.userId, a.sid, inv.team_id);
  }
}
