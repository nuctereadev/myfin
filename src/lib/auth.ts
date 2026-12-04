import { betterAuth } from "better-auth";
import { prismaAdapter } from "@better-auth/prisma-adapter";
import { nextCookies } from "better-auth/next-js";
import { prisma } from "./db";
import { applySignupTrial } from "./platform-settings";
import { appLink } from "./app-url";
import { sendEmail } from "./email";
import { resetPasswordEmail } from "./email-templates";

/** How long a reset link stays usable; must match the copy in the email. */
const RESET_TOKEN_TTL_MINUTES = 60;

const isProduction = process.env.NODE_ENV === "production";

/**
 * Extra origins can be provided as a comma-separated list, e.g.
 * BETTER_AUTH_TRUSTED_ORIGINS="https://staging.example.com,https://foo.vercel.app"
 */
const extraTrustedOrigins = (process.env.BETTER_AUTH_TRUSTED_ORIGINS ?? "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

const productionFallback = "https://myfin.dequa.ir";

export const auth = betterAuth({
  appName: "MyFin",
  secret: process.env.BETTER_AUTH_SECRET,
  /**
   * Dynamic base URL: the same deployment is served from the custom domain and
   * from Vercel preview URLs, so the request host is validated against this
   * allow-list instead of being pinned to a single BETTER_AUTH_URL value.
   */
  baseURL: {
    allowedHosts: [
      "myfin.dequa.ir",
      "myfin-bice.vercel.app",
      "myfin-*.vercel.app",
      ...(isProduction ? [] : ["localhost:*", "127.0.0.1:*"]),
    ],
    protocol: isProduction ? "https" : "auto",
    fallback: process.env.BETTER_AUTH_URL ?? (isProduction ? productionFallback : "http://localhost:3000"),
  },
  trustedOrigins: extraTrustedOrigins,
  database: prismaAdapter(prisma, { provider: "postgresql" }),
  emailAndPassword: {
    enabled: true,
    autoSignIn: true,
    minPasswordLength: 8,
    maxPasswordLength: 128,
    resetPasswordTokenExpiresIn: RESET_TOKEN_TTL_MINUTES * 60,
    /** A reset means the old password may be compromised: drop every session. */
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, token }) => {
      // The link points at our own page, which posts the raw token back to
      // Better Auth. The token is single-use and expires with the TTL above.
      const resetUrl = appLink(
        `/reset-password?token=${encodeURIComponent(token)}`,
      );
      const content = resetPasswordEmail({
        name: user.name,
        resetUrl,
        expiresInMinutes: RESET_TOKEN_TTL_MINUTES,
      });

      try {
        await sendEmail({ to: user.email, ...content });
      } catch (error) {
        // Delivery problems are logged, never returned: the endpoint must not
        // reveal whether an address exists in the database.
        console.error("[email] password reset delivery failed", error);
      }
    },
    onPasswordReset: async ({ user }) => {
      await prisma.auditLog.create({
        data: {
          userId: user.id,
          action: "PASSWORD_RESET",
          targetType: "user",
          targetId: user.id,
        },
      });
    },
  },
  session: {
    expiresIn: 60 * 60 * 24 * 30,
    updateAge: 60 * 60 * 24,
  },
  rateLimit: {
    enabled: true,
    window: 60,
    max: 20,
  },
  databaseHooks: {
    session: {
      create: {
        before: async (session) => {
          const user = await prisma.user.findUnique({
            where: { id: session.userId },
            select: { status: true },
          });
          if (!user || user.status !== "ACTIVE") return false;
          return { data: session };
        },
      },
    },
    user: {
      create: {
        after: async (user) => {
          await prisma.userSettings.create({
            data: { userId: user.id },
          });
          // Optional Pro trial configured in the admin panel (0 = none).
          await applySignupTrial(user.id);
        },
      },
    },
  },
  plugins: [nextCookies()],
});

export type Session = typeof auth.$Infer.Session;
