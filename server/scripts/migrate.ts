import { fileURLToPath } from "node:url";
import { createDb, migrate } from "../src/db.js";

const db = createDb(process.env.DATABASE_URL ?? "");
const ran = await migrate(db, fileURLToPath(new URL("../migrations", import.meta.url)));
console.log(ran.length ? `applied: ${ran.join(", ")}` : "up to date");
await db.end();
