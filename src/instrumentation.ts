/**
 * Runs once when the server starts. Surfaces misconfiguration that would
 * otherwise stay invisible until a user complains about a missing email.
 */
export async function register() {
  // The email client only runs in the Node.js runtime.
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  const { emailConfigWarning } = await import("./lib/email");
  const warning = emailConfigWarning();
  if (warning) console.error(warning);
}
