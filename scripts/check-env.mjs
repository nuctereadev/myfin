import fs from "node:fs";
for (const f of [".env", ".env.local"]) {
  if (!fs.existsSync(f)) { console.log(f, "missing"); continue; }
  const txt = fs.readFileSync(f, "utf8");
  const m = txt.match(/^DATABASE_URL\s*=\s*"?([^"\r\n]+)"?/m);
  const d = txt.match(/^DIRECT_URL\s*=\s*"?([^"\r\n]+)"?/m);
  const mask = (u) => u ? u.replace(/:\/\/([^:]+):[^@]+@/, "://$1:***@") : null;
  console.log(f, "DATABASE_URL=", mask(m?.[1]), "DIRECT_URL=", mask(d?.[1]));
}
