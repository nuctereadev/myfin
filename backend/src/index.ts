import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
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

export interface ControlPlaneRuntime {
  handler: (
    req: import("node:http").IncomingMessage,
    res: import("node:http").ServerResponse,
  ) => Promise<void>;
  publicKeyHex: string;
}

let cached: ControlPlaneRuntime | null = null;

export async function buildControlPlaneRuntime(): Promise<ControlPlaneRuntime> {
  if (cached) return cached;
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

  const wrapped = (
    req: import("node:http").IncomingMessage,
    res: import("node:http").ServerResponse,
  ) => {
    return handler(req, res).catch((err) => {
      console.error("[myfin-control-plane] unhandled error:", err);
      if (!res.headersSent) {
        res.writeHead(500, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "Internal Server Error" }));
      }
    });
  };

  cached = { handler: wrapped, publicKeyHex: signer.publicKeyHex };
  return cached;
}

export async function main(): Promise<void> {
  const port = Number(process.env.PORT ?? "4100");
  const runtime = await buildControlPlaneRuntime();
  const server = createServer((req, res) => {
    void runtime.handler(req, res);
  });
  server.listen(port, () => {
    console.log(
      `[myfin-control-plane] listening on :${port} (Ed25519 pubkey ${runtime.publicKeyHex})`,
    );
  });
}

const isMainModule =
  !!process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMainModule) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
