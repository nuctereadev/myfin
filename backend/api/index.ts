import { buildControlPlaneRuntime } from "../src/index.ts";

let runtimePromise: ReturnType<typeof buildControlPlaneRuntime> | null = null;

export default async function handler(req: any, res: any) {
  if (!runtimePromise) runtimePromise = buildControlPlaneRuntime();
  const runtime = await runtimePromise;
  await runtime.handler(req, res);
}
