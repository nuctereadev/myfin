import "dotenv/config";
import { Client } from "pg";
const c = new Client({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL });
await c.connect();
const u = await c.query('select id from "user" where email=$1', ["test.miad@example.com"]);
const userId = u.rows[0].id;
const keys = ["multiWallets","debts","documents","reconciliation","analytics","budgets","recurring","goals","reminders","documentArchive","exports","calculator"];
for (const key of keys) {
  await c.query(
    `insert into user_feature (id, "userId", key, enabled, "createdAt", "updatedAt")
     values (md5(random()::text || clock_timestamp()::text), $1, $2, true, now(), now())
     on conflict ("userId", key) do update set enabled = true, "updatedAt" = now()`,
    [userId, key],
  );
}
const rows = await c.query('select key, enabled from user_feature where "userId"=$1 order by key', [userId]);
console.log(JSON.stringify(rows.rows, null, 2));
await c.end();
