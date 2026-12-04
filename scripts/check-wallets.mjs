import "dotenv/config";
import { Client } from "pg";
const c = new Client({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL });
await c.connect();
const u = await c.query('select id from "user" where email=$1', ["test.miad@example.com"]);
const w = await c.query('select id,name,type,"initialBalance","isPrimary","deletedAt","createdAt" from wallet where "userId"=$1 order by "createdAt"', [u.rows[0].id]);
console.log(JSON.stringify(w.rows, null, 2));
await c.end();
