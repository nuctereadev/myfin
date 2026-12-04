/**
 * Transactional email delivery.
 *
 * Uses Resend's HTTP API through fetch, so no extra dependency is added and the
 * same code runs on Vercel. When no API key is configured the message is skipped:
 * in development it is printed to the server log so the reset flow stays testable
 * without credentials, while production logs only a warning.
 */

const RESEND_ENDPOINT = "https://api.resend.com/emails";
const DEFAULT_FROM = "MyFin <no-reply@myfin.dequa.ir>";
/** `Name <a@b.co>` or `a@b.co`; anything else is rejected by Resend. */
const EMAIL_ADDRESS = /^[^\s<>()[\],;"]+@[^\s<>()[\],;"]+\.[^\s<>()[\],;"]+$/;

export interface OutgoingEmail {
  to: string;
  subject: string;
  html: string;
  text: string;
}

/** Reads an env var, ignoring blank values and the quotes a .env file adds. */
function cleanEnv(name: string): string | null {
  const raw = process.env[name]?.trim();
  if (!raw) return null;
  const unquoted = raw.replace(/^["']|["']$/g, "").trim();
  return unquoted.length > 0 ? unquoted : null;
}

export function isEmailConfigured(): boolean {
  return Boolean(cleanEnv("RESEND_API_KEY"));
}

function configuredFrom(): string | null {
  return cleanEnv("EMAIL_FROM");
}

/** The bare address inside a sender string, or null when it does not parse. */
function senderAddress(sender: string): string | null {
  const bracketed = sender.match(/<([^<>]+)>/);
  const candidate = (bracketed?.[1] ?? sender).trim();
  return EMAIL_ADDRESS.test(candidate) ? candidate : null;
}

/**
 * Every production misconfiguration that stops mail from being delivered.
 * Empty outside production, because development intentionally logs the body
 * instead of sending it.
 */
export function emailConfigIssues(): string[] {
  if (process.env.NODE_ENV !== "production") return [];

  const issues: string[] = [];

  if (!cleanEnv("RESEND_API_KEY")) {
    issues.push(
      "RESEND_API_KEY is not set, so no email is sent and password reset links are NOT delivered to anyone.",
    );
  }

  const from = configuredFrom();
  if (!from) {
    issues.push(
      `EMAIL_FROM is not set, so the built-in fallback sender "${DEFAULT_FROM}" is used; Resend rejects it unless that exact domain is verified on the account.`,
    );
  } else if (!senderAddress(from)) {
    issues.push(
      `EMAIL_FROM ("${from}") does not contain a valid email address; expected "MyFin <no-reply@your-domain.tld>" or "no-reply@your-domain.tld", and Resend will reject every message until it is fixed.`,
    );
  }

  return issues;
}

/**
 * Returns a loud, actionable message when production is missing or misusing its
 * email credentials, or null when there is nothing to report. Logged once at
 * server start (src/instrumentation.ts) and on every skipped send, so a password
 * reset that never reaches the inbox can never pass silently.
 */
export function emailConfigWarning(): string | null {
  const issues = emailConfigIssues();
  if (issues.length === 0) return null;
  return (
    `[email:config] ${issues.join(" ")} ` +
    "Set RESEND_API_KEY and EMAIL_FROM (a sender on the verified domain) in the deployment environment, then redeploy."
  );
}

function fromAddress(): string {
  return configuredFrom() ?? DEFAULT_FROM;
}

/**
 * Sends one transactional email. Throws only when a configured provider rejects
 * the message; callers decide whether the failure is safe to surface.
 */
export async function sendEmail({
  to,
  subject,
  html,
  text,
}: OutgoingEmail): Promise<{ delivered: boolean }> {
  const apiKey = cleanEnv("RESEND_API_KEY");
  const warning = emailConfigWarning();

  if (!apiKey) {
    if (process.env.NODE_ENV === "production") {
      // console.error, not warn: a skipped send is a lost reset link, not noise.
      console.error(`${warning ?? "[email:config] RESEND_API_KEY is missing in production."} Skipped "${subject}".`);
    } else {
      // Development/test: the body (and so the reset link) stays in the log.
      console.info(
        `[email:not-sent] to=${to}\nsubject=${subject}\n${text}`,
      );
    }
    return { delivered: false };
  }

  // A key is present but the sender is unusable: still attempt the send, but
  // leave the reason in the log next to the rejection.
  if (warning) console.error(`${warning} Sending "${subject}" anyway; Resend will likely reject it.`);

  const response = await fetch(RESEND_ENDPOINT, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: fromAddress(),
      to: [to],
      subject,
      html,
      text,
    }),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(
      `Resend rejected the message (${response.status}): ${detail.slice(0, 300)}`,
    );
  }

  return { delivered: true };
}
