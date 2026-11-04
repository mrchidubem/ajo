import { fileURLToPath } from "node:url";
import { createPool, migrate } from "../src/kernel/db.js";

if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required");
const db = createPool(process.env.DATABASE_URL);
const ran = await migrate(db, fileURLToPath(new URL("../migrations", import.meta.url)));
console.log(ran.length ? `applied: ${ran.join(", ")}` : "nothing to apply");
await db.end();
