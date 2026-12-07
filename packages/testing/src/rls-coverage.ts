import type { Client } from "pg";

export interface RlsGap { table: string; problem: string }

/** Tables that are exempt from the team_id rule (identity and tenant tables themselves). */
export const TEAM_EXEMPT = new Set(["users", "teams", "team_members", "team_invites", "refresh_sessions", "schema_migrations"]);

/**
 * Story S0-AT-03: every business table in `public` must have team_id, RLS enabled AND forced,
 * and at least one policy. Returns the gaps; CI fails when the list is not empty.
 */
export async function findRlsGaps(db: Client): Promise<RlsGap[]> {
  const { rows } = await db.query<{ table: string; has_team: boolean; rls: boolean; forced: boolean; policies: number }>(`
    SELECT c.relname AS table,
           EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'team_id' AND NOT a.attisdropped) AS has_team,
           c.relrowsecurity AS rls, c.relforcerowsecurity AS forced,
           (SELECT count(*)::int FROM pg_policy p WHERE p.polrelid = c.oid) AS policies
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') ORDER BY 1`);
  const gaps: RlsGap[] = [];
  for (const r of rows) {
    if (TEAM_EXEMPT.has(r.table)) continue;
    if (!r.has_team) gaps.push({ table: r.table, problem: "no team_id column" });
    if (!r.rls) gaps.push({ table: r.table, problem: "row level security not enabled" });
    else if (!r.forced) gaps.push({ table: r.table, problem: "row level security not forced" });
    if (r.rls && r.policies === 0) gaps.push({ table: r.table, problem: "no policy" });
  }
  return gaps;
}
