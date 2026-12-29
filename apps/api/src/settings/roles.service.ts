import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { ACCESS_ROLES, type TeamRole, type TeamRoleInput } from "@dhagabook/shared";
import { Db } from "../db/db.service";

/** What is stored for a chosen role: a ready-made one by name, or one the company made (its id). */
export async function storedRole(db: Db, choice: string): Promise<{ role: string; roleId: string | null }> {
  if ((ACCESS_ROLES as readonly string[]).includes(choice)) return { role: choice, roleId: null };
  if (!(await db.one("SELECT 1 FROM team_roles WHERE id = $1 AND team_id = app_tid()", [choice]))) throw new BadRequestException("That role no longer exists. Choose another one.");
  return { role: "custom", roleId: choice };
}

/** Roles a company makes itself. Changing one applies to everyone who has it from their next click: rights are read on every request. */
@Injectable()
export class RolesService {
  constructor(private readonly db: Db) {}

  list(): Promise<TeamRole[]> {
    return this.db.q<TeamRole>(`SELECT r.id, r.name, r.access, (SELECT count(*)::int FROM team_members m WHERE m.team_id = r.team_id AND m.role_id = r.id) AS people
      FROM team_roles r WHERE r.team_id = app_tid() ORDER BY lower(r.name)`);
  }

  private async free(name: string, except: string | null) {
    if (await this.db.one("SELECT 1 FROM team_roles WHERE team_id = app_tid() AND lower(name) = lower($1) AND id IS DISTINCT FROM $2::uuid", [name, except])) throw new ConflictException(`You already have a role called "${name}".`);
  }

  async add(userId: string, b: TeamRoleInput): Promise<{ id: string }> {
    await this.free(b.name, null);
    return (await this.db.one<{ id: string }>("INSERT INTO team_roles (team_id, name, access, created_by) VALUES (app_tid(), $1, $2, $3) RETURNING id", [b.name, JSON.stringify(b.access), userId]))!;
  }

  /** How many people have the role, and how many open invites carry it. */
  private async held(id: string) {
    return (await this.db.one<{ people: number; invites: number }>(`SELECT (SELECT count(*)::int FROM team_members WHERE team_id = app_tid() AND role_id = $1) AS people,
      (SELECT count(*)::int FROM team_invites WHERE team_id = app_tid() AND role_id = $1 AND accepted_at IS NULL AND expires_at > now()) AS invites`, [id]))!;
  }

  /** Changing a role changes what the people who have it can open, so once someone has it that is for the owner, like changing anyone's role. */
  async change(owner: boolean, id: string, b: TeamRoleInput): Promise<{ id: string }> {
    if (!owner) { const n = await this.held(id); if (n.people || n.invites) throw new ForbiddenException("Someone already has this role, so only the owner can change it."); }
    await this.free(b.name, id);
    const r = await this.db.one<{ id: string }>("UPDATE team_roles SET name = $2, access = $3 WHERE id = $1 AND team_id = app_tid() RETURNING id", [id, b.name, JSON.stringify(b.access)]);
    if (!r) throw new NotFoundException("Role not found");
    return r;
  }

  async remove(id: string): Promise<void> {
    const n = await this.held(id);
    if (n.people) throw new ConflictException(`${n.people} ${n.people === 1 ? "person has" : "people have"} this role. Give them another role first.`);
    if (n.invites) throw new ConflictException("Someone is invited with this role. Cancel that invite first.");
    if (!(await this.db.one("DELETE FROM team_roles WHERE id = $1 AND team_id = app_tid() RETURNING id", [id]))) throw new NotFoundException("Role not found");
    await this.db.q("UPDATE work_places SET roles = array_remove(roles, $1::text) WHERE $1::text = ANY (roles)", [id]);
  }
}
