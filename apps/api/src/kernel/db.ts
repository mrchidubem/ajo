import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";

// bigint columns are integer kobo: far below Number.MAX_SAFE_INTEGER for this product, so Number is safe
pg.types.setTypeParser(20, (v) => Number(v));
// date columns stay plain YYYY-MM-DD strings, never shifted by a time zone
pg.types.setTypeParser(1082, (v) => v);

export type Db = pg.Pool;
/** Anything that can run a query: the pool, or a transaction's client. Repositories take this. */
export type Q = Pick<pg.PoolClient, "query">;

export const createPool = (url: string, max = 10): Db => new pg.Pool({ connectionString: url, max });

export async function tx<T>(db: Db, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await db.connect();
  try {
    await c.query("begin");
    const out = await fn(c);
    await c.query("commit");
    return out;
  } catch (e) {
    await c.query("rollback").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

/** Applies each file not yet applied, in order, each in one transaction (a `-- no-transaction` file runs bare). */
export async function migrate(db: Db, dir: string): Promise<string[]> {
  await db.query(
    "create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())",
  );
  const done = new Set((await db.query("select name from schema_migrations")).rows.map((r) => r.name as string));
  const ran: string[] = [];
  for (const file of readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()) {
    if (done.has(file)) continue;
    const sql = readFileSync(join(dir, file), "utf8");
    if (sql.startsWith("-- no-transaction")) {
      await db.query(sql);
      await db.query("insert into schema_migrations(name) values ($1)", [file]);
    } else {
      await tx(db, async (c) => {
        await c.query(sql);
        await c.query("insert into schema_migrations(name) values ($1)", [file]);
      });
    }
    ran.push(file);
  }
  return ran;
}
