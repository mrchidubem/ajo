import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";

// bigint columns are integer kobo: well inside Number's safe range for this product
pg.types.setTypeParser(20, (v) => Number(v));
// date columns stay plain YYYY-MM-DD strings, never shifted by a time zone
pg.types.setTypeParser(1082, (v) => v);

export type Db = pg.Pool;
export type Q = Pick<pg.PoolClient, "query">;

export const createDb = (url: string): Db => new pg.Pool({ connectionString: url, max: 10 });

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

export async function migrate(db: Db, dir: string): Promise<string[]> {
  await db.query("create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())");
  const done = new Set((await db.query("select name from schema_migrations")).rows.map((r) => r.name as string));
  const ran: string[] = [];
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".sql")).sort()) {
    if (done.has(f)) continue;
    await tx(db, async (c) => {
      await c.query(readFileSync(join(dir, f), "utf8"));
      await c.query("insert into schema_migrations(name) values ($1)", [f]);
    });
    ran.push(f);
  }
  return ran;
}
