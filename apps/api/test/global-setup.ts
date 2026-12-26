import { startTestDb } from "@dhagabook/testing";
import { migrate } from "../src/db/migrate";

/** One Postgres container for all integration test files; each file creates its own users and teams. */
export default async function setup() {
  const db = await startTestDb();
  await migrate(db.ownerUrl);
  process.env.CASH_BOOK = "on"; // locked in the app for now; the tests keep it working
  process.env.TEST_ADMIN_URL = db.adminUrl;
  process.env.TEST_OWNER_URL = db.ownerUrl;
  process.env.TEST_USER_URL = db.userUrl;
  return () => db.stop();
}
