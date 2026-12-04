import "dotenv/config";
import { Client } from "pg";
const c = new Client({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL });
await c.connect();
const u = await c.query('select id from "user" where email=$1', ["test.miad@example.com"]);
const s = await c.query('select "themeName","themeMode" from user_settings where "userId"=$1', [u.rows[0].id]);
console.log(JSON.stringify(s.rows));
await c.end();
