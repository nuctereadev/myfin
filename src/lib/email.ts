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

export interface OutgoingEmail {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export function isEmailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY?.trim());
}

/**
 * Returns a loud, actionable message when production is missing its email
 * credentials, or null when there is nothing to report. Logged once at server
 * start (src/instrumentation.ts) and on every skipped send, so a password reset
 * that never reaches the inbox can never pass silently.
 */
export function emailConfigWarning(): string | null {
  if (process.env.NODE_ENV !== "production" || isEmailConfigured()) {
    return null;
  }
  return (
    "[email:config] RESEND_API_KEY is missing in production: transactional email is disabled " +
    "and password reset links are NOT delivered to anyone. " +
    "Set RESEND_API_KEY and EMAIL_FROM (a sender on the verified domain) in the deployment environment, then redeploy."
  );
}

function fromAddress(): string {
  const configured = process.env.EMAIL_FROM?.trim();
  return configured && configured.length > 0 ? configured : DEFAULT_FROM;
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
  const apiKey = process.env.RESEND_API_KEY?.trim();

  if (!apiKey) {
    if (process.env.NODE_ENV === "production") {
      // console.error, not warn: a skipped send is a lost reset link, not noise.
      console.error(
        `${emailConfigWarning() ?? "[email:config] RESEND_API_KEY is missing in production."} ` +
          `Skipped "${subject}".`,
      );
    } else {
      // Development/test: the body (and so the reset link) stays in the log.
      console.info(
        `[email:not-sent] to=${to}\nsubject=${subject}\n${text}`,
      );
    }
    return { delivered: false };
  }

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
