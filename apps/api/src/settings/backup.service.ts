import { Injectable } from "@nestjs/common";
import { Db } from "../db/db.service";

/** Columns that hold secrets or login material: never written into a backup file. */
const SECRET_COLUMN = /token|secret|password|hash|api_?key|credential|access_key|otp/i;
/** Hard ceiling per table so one huge table cannot exhaust the server. A team this size is far below it. */
const ROW_CAP = 500_000;

export interface TeamBackup {
  format: "dhagabook-backup";
  version: 1;
  exportedAt: string;
  teamId: string;
  /** Table name to its rows, every column except the secret ones. */
  tables: Record<string, Record<string, unknown>[]>;
}

/** Everything the team has entered, as one JSON document (owner only; the controller checks the role). */
@Injectable()
export class BackupService {
  constructor(private readonly db: Db) {}

  async build(teamId: string): Promise<TeamBackup> {
    const cols = await this.db.q<{ table_name: string; column_name: string }>(
      "SELECT c.table_name, c.column_name FROM information_schema.columns c WHERE c.table_schema = 'public' AND c.table_name IN (SELECT table_name FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'team_id') ORDER BY c.table_name, c.ordinal_position");
    const byTable = new Map<string, string[]>();
    for (const c of cols) {
      if (SECRET_COLUMN.test(c.column_name)) continue;
      byTable.set(c.table_name, [...(byTable.get(c.table_name) ?? []), c.column_name]);
    }
    const tables: TeamBackup["tables"] = {};
    for (const [table, names] of byTable) {
      const list = names.map((n) => `"${n.replace(/"/g, '""')}"`).join(", ");
      // Every table is read with its team filter as well as the row-level security policy: a backup never includes another company.
      tables[table] = await this.db.q<Record<string, unknown>>(`SELECT ${list} FROM "${table.replace(/"/g, '""')}" WHERE team_id = $1 LIMIT ${ROW_CAP}`, [teamId]);
    }
    return { format: "dhagabook-backup", version: 1, exportedAt: new Date().toISOString(), teamId, tables };
  }
}
