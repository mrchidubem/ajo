import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import EmbeddedPostgres from "embedded-postgres";
import { createPool, migrate } from "../../src/kernel/db.js";

// A real PostgreSQL for the whole run. CI gives one through TEST_DATABASE_URL; a laptop starts its own.
export default async function setup() {
  const migrations = fileURLToPath(new URL("../../migrations", import.meta.url));
  let url = process.env.TEST_DATABASE_URL;
  let stop = async () => {};
  if (!url) {
    const dir = mkdtempSync(join(tmpdir(), "ajo-test-pg-"));
    const port = 54000 + Math.floor(Math.random() * 900);
    const pg = new EmbeddedPostgres({
      databaseDir: dir,
      user: "ajo",
      password: "ajo",
      port,
      persistent: false,
      initdbFlags: ["--encoding=UTF8", "--locale=C"],
      onLog: () => {},
      onError: () => {},
    });
    await pg.initialise();
    await pg.start();
    await pg.createDatabase("ajo_test");
    url = `postgres://ajo:ajo@localhost:${port}/ajo_test`;
    stop = async () => {
      await pg.stop();
      rmSync(dir, { recursive: true, force: true });
    };
  }
  const db = createPool(url);
  await migrate(db, migrations);
  await db.end();
  process.env.TEST_DATABASE_URL = url;
  return stop;
}
