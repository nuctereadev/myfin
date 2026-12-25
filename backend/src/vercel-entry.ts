import { buildControlPlaneRuntime } from "./index.ts";

let runtimePromise: ReturnType<typeof buildControlPlaneRuntime> | null = null;

export default async function handler(req: any, res: any) {
  try {
    if (!runtimePromise) runtimePromise = buildControlPlaneRuntime();
    const runtime = await runtimePromise;
    await runtime.handler(req, res);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[myfin-control-plane] handler error:", err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ error: "Internal Server Error", detail: message }));
    }
  }
}
