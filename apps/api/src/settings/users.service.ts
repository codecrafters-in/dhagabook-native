import { Injectable } from "@nestjs/common";
import type { AuthInfo } from "../auth/auth.guard";
import type { TeamUser } from "@dhagabook/shared";
import { Db } from "../db/db.service";
import { TeamsService } from "../teams/teams.service";

@Injectable()
export class UsersService {
  constructor(private readonly db: Db, private readonly teams: TeamsService) {}

  /** Members plus invites not yet accepted, as one list. Godown and phone come from the invite the member joined with, or the phone from their employee record. */
  async list(): Promise<TeamUser[]> {
    const members = await this.db.q<TeamUser>(
      `SELECT m.user_id AS id, 'member' AS kind, u.name, u.email, coalesce(nullif(i.phone, ''), (SELECT e.phone FROM employees e WHERE e.team_id = m.team_id AND e.user_id = m.user_id), '') AS phone, coalesce(m.role_id::text, m.role) AS role, (SELECT r.name FROM team_roles r WHERE r.team_id = m.team_id AND r.id = m.role_id) AS "roleName", coalesce(g.name, 'All') AS godown,
              (SELECT max(s.created_at) FROM refresh_sessions s WHERE s.user_id = u.id)::text AS "lastSeen", 'Active' AS status
       FROM team_members m JOIN users u ON u.id = m.user_id
       LEFT JOIN LATERAL (SELECT phone, godown_id FROM team_invites WHERE team_id = m.team_id AND lower(email) = lower(u.email) AND accepted_at IS NOT NULL ORDER BY created_at DESC LIMIT 1) i ON true
       LEFT JOIN godowns g ON g.team_id = m.team_id AND g.id = i.godown_id
       ORDER BY (m.role = 'owner') DESC, u.name`);
    const invites = await this.db.q<TeamUser>(
      `SELECT i.id, 'invite' AS kind, i.name, i.email, i.phone, coalesce(i.role_id::text, i.role) AS role, (SELECT r.name FROM team_roles r WHERE r.team_id = i.team_id AND r.id = i.role_id) AS "roleName", coalesce(g.name, 'All') AS godown, NULL AS "lastSeen", 'Invited' AS status
       FROM team_invites i LEFT JOIN godowns g ON g.team_id = i.team_id AND g.id = i.godown_id
       WHERE i.accepted_at IS NULL AND i.expires_at > now() ORDER BY i.created_at DESC`);
    return [...members, ...invites];
  }

  async invite(a: AuthInfo, teamId: string, b: { name: string; email: string; phone: string; role: string; godownId?: string | null }): Promise<{ users: TeamUser[]; link: string; mailed: boolean }> {
    const { id, link, mailed } = await this.teams.invite(a, teamId, b.email, b.role);
    await this.db.q("UPDATE team_invites SET name = $2, phone = $3, godown_id = $4 WHERE id = $1", [id, b.name, b.phone, b.godownId ?? null]);
    return { users: await this.list(), link, mailed };
  }
}
