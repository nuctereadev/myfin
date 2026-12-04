import "dotenv/config";
import { Client } from "pg";
const c = new Client({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL });
await c.connect();
const u = await c.query('select id from "user" where email=$1', ["test.miad@example.com"]);
await c.query('update user_settings set "themeName"=$1, "themeMode"=$2 where "userId"=$3', ["ruby","dark",u.rows[0].id]);
const s = await c.query('select "themeName","themeMode" from user_settings where "userId"=$1', [u.rows[0].id]);
console.log("set", JSON.stringify(s.rows));
await c.end();
