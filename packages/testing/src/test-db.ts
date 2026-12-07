import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Client } from "pg";

export interface TestDb {
  /** Superuser: for test setup only. */
  adminUrl: string;
  /** Runs migrations. Owns the tables. */
  ownerUrl: string;
  /** What the API uses. Cannot bypass row-level security. */
  userUrl: string;
  stop(): Promise<void>;
}

const OWNER_PASSWORD = "owner_test";
const USER_PASSWORD = "user_test";

/** A throwaway Postgres 18 with the same roles as infra/postgres/init/01-roles.sh. */
export async function startTestDb(image = "postgres:18"): Promise<TestDb> {
  const container: StartedPostgreSqlContainer = await new PostgreSqlContainer(image).withDatabase("dhagabook_test").start();
  const adminUrl = container.getConnectionUri();
  const admin = new Client({ connectionString: adminUrl });
  await admin.connect();
  await admin.query(`
    CREATE ROLE app_owner LOGIN PASSWORD '${OWNER_PASSWORD}' NOBYPASSRLS;
    CREATE ROLE app_user LOGIN PASSWORD '${USER_PASSWORD}' NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE;
    GRANT ALL ON DATABASE dhagabook_test TO app_owner;
    GRANT CONNECT ON DATABASE dhagabook_test TO app_user;
    ALTER SCHEMA public OWNER TO app_owner;
    GRANT USAGE ON SCHEMA public TO app_user;
    ALTER DEFAULT PRIVILEGES FOR ROLE app_owner IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app_user;
    ALTER DEFAULT PRIVILEGES FOR ROLE app_owner IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO app_user;
    CREATE EXTENSION IF NOT EXISTS pg_trgm; CREATE EXTENSION IF NOT EXISTS pgcrypto;`);
  await admin.end();
  const as = (user: string, pw: string) => `postgres://${user}:${pw}@${container.getHost()}:${container.getPort()}/dhagabook_test`;
  return { adminUrl, ownerUrl: as("app_owner", OWNER_PASSWORD), userUrl: as("app_user", USER_PASSWORD), stop: async () => void (await container.stop()) };
}

/** Run `fn` on a fresh connection, always closing it. */
export async function withClient<T>(url: string, fn: (c: Client) => Promise<T>): Promise<T> {
  const c = new Client({ connectionString: url });
  await c.connect();
  try { return await fn(c); } finally { await c.end(); }
}
