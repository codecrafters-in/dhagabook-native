import { migrate } from "./migrate";

const url = process.env.MIGRATION_DATABASE_URL;
if (!url) throw new Error("MIGRATION_DATABASE_URL is required");
migrate(url).then((a) => console.warn(a.length ? `applied: ${a.join(", ")}` : "up to date"), (e) => { console.error(e); process.exit(1); });
