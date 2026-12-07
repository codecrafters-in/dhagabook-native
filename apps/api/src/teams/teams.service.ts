import { ConflictException, ForbiddenException, GoneException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import type { MemberInfo, Role, TeamSummary, TokenPair } from "@dhagabook/shared";
import { AuthService } from "../auth/auth.service";
import { randomToken, sha256 } from "../auth/crypto";
import { MAILER, type Mailer } from "../auth/mailer";
import { Db } from "../db/db.service";
import type { AuthInfo } from "../auth/auth.guard";

const INVITE_DAYS = 7;

@Injectable()
export class TeamsService {
  constructor(private readonly db: Db, private readonly auth: AuthService, @Inject(MAILER) private readonly mailer: Mailer) {}

  private requireActive(a: AuthInfo, teamId: string) {
    // Team data is only reachable through the active team; anything else looks like it does not exist.
    if (a.teamId !== teamId) throw new NotFoundException("Team not found");
  }
  private requireManager(a: AuthInfo) {
    if (a.role !== "owner" && a.role !== "manager") throw new ForbiddenException("Only owners and managers can do this");
  }

  async create(a: AuthInfo, name: string): Promise<TokenPair & { team: TeamSummary }> {
    const t = await this.db.one<{ id: string }>("INSERT INTO teams (name, owner_id) VALUES ($1, $2) RETURNING id", [name, a.userId]);
    await this.db.q("INSERT INTO team_members (team_id, user_id, role) VALUES ($1, $2, 'owner')", [t!.id, a.userId]);
    const tokens = await this.auth.setActiveTeam(a.userId, a.sid, t!.id);
    return { ...tokens, team: { id: t!.id, name, role: "owner" } };
  }

  list(a: AuthInfo): Promise<TeamSummary[]> {
    return this.db.q<TeamSummary>("SELECT t.id, t.name, m.role FROM team_members m JOIN teams t ON t.id = m.team_id WHERE m.user_id = $1 ORDER BY t.name", [a.userId]);
  }

  async get(a: AuthInfo, id: string): Promise<TeamSummary> {
    const t = await this.db.one<TeamSummary>("SELECT t.id, t.name, m.role FROM teams t JOIN team_members m ON m.team_id = t.id AND m.user_id = $2 WHERE t.id = $1", [id, a.userId]);
    if (!t) throw new NotFoundException("Team not found");
    return t;
  }

  async switchTo(a: AuthInfo, id: string): Promise<TokenPair> {
    await this.get(a, id);
    return this.auth.setActiveTeam(a.userId, a.sid, id);
  }

  async members(a: AuthInfo, id: string): Promise<MemberInfo[]> {
    this.requireActive(a, id);
    return this.db.q<MemberInfo>(
      `SELECT u.id AS "userId", u.name, u.email, m.role FROM team_members m JOIN users u ON u.id = m.user_id WHERE m.team_id = $1 ORDER BY u.name`, [id]);
  }

  async invite(a: AuthInfo, id: string, email: string, role: Exclude<Role, "owner">): Promise<{ id: string }> {
    this.requireActive(a, id);
    this.requireManager(a);
    const already = await this.db.one("SELECT 1 FROM team_members m JOIN users u ON u.id = m.user_id WHERE m.team_id = $1 AND lower(u.email) = $2", [id, email]);
    if (already) throw new ConflictException("Already a member");
    const token = randomToken();
    const inv = await this.db.one<{ id: string }>(
      "INSERT INTO team_invites (team_id, email, role, token_hash, invited_by, expires_at) VALUES ($1, $2, $3, $4, $5, now() + make_interval(days => $6)) RETURNING id",
      [id, email, role, sha256(token), a.userId, INVITE_DAYS]);
    const team = await this.db.one<{ name: string }>("SELECT name FROM teams WHERE id = $1", [id]);
    await this.mailer.send({ to: email, subject: `Join ${team?.name ?? "a team"} on Dhagabook`, text: `You were invited to join ${team?.name ?? "a team"} as ${role}. Accept: ${process.env.APP_URL ?? "http://localhost:3000"}/invite?token=${token}` });
    return { id: inv!.id };
  }

  async removeMember(a: AuthInfo, id: string, userId: string): Promise<void> {
    this.requireActive(a, id);
    this.requireManager(a);
    const target = await this.db.one<{ role: string }>("SELECT role FROM team_members WHERE team_id = $1 AND user_id = $2", [id, userId]);
    if (!target) throw new NotFoundException("Member not found");
    if (target.role === "owner") throw new ForbiddenException("The owner cannot be removed");
    await this.db.q("DELETE FROM team_members WHERE team_id = $1 AND user_id = $2", [id, userId]);
  }

  async leave(a: AuthInfo, id: string): Promise<void> {
    const me = await this.db.one<{ role: string }>("SELECT role FROM team_members WHERE team_id = $1 AND user_id = $2", [id, a.userId]);
    if (!me) throw new NotFoundException("Team not found");
    if (me.role === "owner") throw new ConflictException("The owner cannot leave the team");
    await this.db.q("DELETE FROM team_members WHERE team_id = $1 AND user_id = $2", [id, a.userId]);
    if (a.teamId === id) await this.auth.setActiveTeam(a.userId, a.sid, null);
  }

  /** Needs a verified email: the invite is addressed to an email, and only its verified owner may use it. */
  async acceptInvite(a: AuthInfo, token: string): Promise<TokenPair> {
    if (!a.verified) throw new ForbiddenException("Verify your email first");
    const inv = await this.db.one<{ id: string; team_id: string; role: string; expired: boolean; accepted: boolean }>(
      "SELECT id, team_id, role, expires_at < now() AS expired, accepted_at IS NOT NULL AS accepted FROM team_invites WHERE token_hash = $1", [sha256(token)]);
    if (!inv) throw new NotFoundException("Invite not found"); // not addressed to this verified email, or no such invite
    if (inv.accepted || inv.expired) throw new GoneException("This invite is no longer valid");
    await this.db.q("INSERT INTO team_members (team_id, user_id, role) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING", [inv.team_id, a.userId, inv.role]);
    await this.db.q("UPDATE team_invites SET accepted_at = now() WHERE id = $1", [inv.id]);
    return this.auth.setActiveTeam(a.userId, a.sid, inv.team_id);
  }
}
