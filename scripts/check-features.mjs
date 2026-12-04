import "dotenv/config";
import { Client } from "pg";
const c = new Client({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL });
await c.connect();
const u = await c.query('select id from "user" where email=$1', ["test.miad@example.com"]);
const tables = await c.query("select table_name from information_schema.tables where table_schema='public' and table_name ilike '%feature%'");
console.log("tables", tables.rows);
for (const t of tables.rows) {
  const rows = await c.query(`select * from "${t.table_name}" where "userId"=$1`, [u.rows[0].id]);
  console.log(t.table_name, JSON.stringify(rows.rows, null, 2));
}
await c.end();
