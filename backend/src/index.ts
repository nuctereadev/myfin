import { createServer } from "node:http";
import { Pool } from "pg";
import { Ed25519Signer } from "./crypto.ts";
import { PostgresControlPlaneRepo } from "./repo.ts";
import { createControlPlaneHandler } from "./server.ts";

function requireEnv(name: string): string {
  const val = process.env[name]?.trim();
  if (!val) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return val;
}

async function main() {
  const port = Number(process.env.PORT ?? "4100");
  const databaseUrl = requireEnv("DATABASE_URL");
  const adminSecret = requireEnv("ADMIN_SECRET");
  const adminAccessToken = requireEnv("ADMIN_ACCESS_TOKEN");
  const rawPem = requireEnv("ED25519_PRIVATE_KEY_PEM");
  let privateKeyPem = "";
  for (let i = 0; i < rawPem.length; i++) {
    if (rawPem.charCodeAt(i) === 92 && rawPem.charCodeAt(i + 1) === 110) {
      privateKeyPem += "\n";
      i++;
    } else {
      privateKeyPem += rawPem[i];
    }
  }
  const publicKeyHex = process.env.ED25519_PUBLIC_KEY_HEX?.trim() || undefined;

  const signer = new Ed25519Signer(privateKeyPem, publicKeyHex);
  const pool = new Pool({ connectionString: databaseUrl });
  const repo = new PostgresControlPlaneRepo(pool);
  await repo.applySchema();

  const handler = createControlPlaneHandler({
    repo,
    signer,
    adminSecret,
    adminAccessToken,
  });

  const server = createServer((req, res) => {
    handler(req, res).catch((err) => {
      console.error("[myfin-control-plane] unhandled error:", err);
      if (!res.headersSent) {
        res.writeHead(500, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "Internal Server Error" }));
      }
    });
  });

  server.listen(port, () => {
    console.log(
      `[myfin-control-plane] listening on :${port} (Ed25519 pubkey ${signer.publicKeyHex})`,
    );
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
