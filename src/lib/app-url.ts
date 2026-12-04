/**
 * Absolute origin for links that are built outside a request (emails, cron
 * jobs). Headers are not available there, so the origin comes from configuration
 * with a production fallback that matches the canonical deployment.
 */
export function appOrigin(): string {
  const configured =
    process.env.APP_URL ??
    process.env.BETTER_AUTH_URL ??
    process.env.NEXT_PUBLIC_APP_URL;

  if (configured && configured.trim()) {
    return configured.trim().replace(/\/+$/, "");
  }

  return process.env.NODE_ENV === "production"
    ? "https://myfin.dequa.ir"
    : "http://localhost:3000";
}

/** Joins the app origin with an absolute-in-app path. */
export function appLink(path: string): string {
  return `${appOrigin()}${path.startsWith("/") ? path : `/${path}`}`;
}
