// Creates the leaderboard tables. Run once per database: DATABASE_URL=... npm run db:migrate
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { neon } from "@neondatabase/serverless";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("Set DATABASE_URL to the Postgres connection string first.");
  process.exit(1);
}
const schema = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "db", "schema.sql"), "utf8");
const statements = schema
  .split(/;\s*$/m)
  .map((s) => s.replace(/--.*$/gm, "").trim())
  .filter(Boolean);
const sql = neon(url);
for (const statement of statements) await sql.query(statement);
console.log(`Applied ${statements.length} statements.`);
