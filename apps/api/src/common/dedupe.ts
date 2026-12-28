import { ConflictException } from "@nestjs/common";
import { createHash } from "node:crypto";
import type { Db } from "../db/db.service";

/**
 * Refuses the same entry twice in a few seconds (a double tap on Save, or a retry after a slow answer).
 * Call it first inside a write that has no Idempotency-Key. The fingerprint is who, what and the exact body.
 * The second of two simultaneous requests waits for the first to commit, then sees its row and is refused.
 */
export async function onceWithin(db: Db, userId: string, what: string, body: unknown, seconds = 6): Promise<void> {
  const key = createHash("sha1").update(`${userId}|${what}|${JSON.stringify(body, (k, v) => (k === "password" ? undefined : v))}`).digest("hex");
  await db.q("DELETE FROM request_dedupe WHERE created_at < now() - interval '1 hour'");
  const r = await db.q("INSERT INTO request_dedupe (team_id, key) VALUES (app_tid(), $1) ON CONFLICT (team_id, key) DO UPDATE SET created_at = clock_timestamp() WHERE request_dedupe.created_at < clock_timestamp() - make_interval(secs => $2::int) RETURNING key", [key, seconds]);
  if (r.length === 0) throw new ConflictException("The same entry was saved a moment ago. It was not saved again.");
}
