import type { Metadata, Viewport } from "next";
import { Vazirmatn } from "next/font/google";
import { ToastProvider } from "@/components/providers/ToastProvider";
import { PwaProvider } from "@/components/pwa/PwaProvider";
import { ThemeApplier } from "@/components/providers/ThemeApplier";
import { CoachProvider } from "@/components/coach/CoachProvider";
import { getOptionalUser } from "@/lib/session";
import { getEntitlements } from "@/lib/plans";
import { prisma } from "@/lib/db";
import { effectiveTheme, effectiveThemeMode, type ThemeMode, type ThemeName } from "@/lib/themes";
import type { PlanName } from "@/lib/plans";
import "./globals.css";

const vazirmatn = Vazirmatn({
  subsets: ["arabic", "latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-vazirmatn",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "MyFin | داشبورد مالی",
    template: "%s | MyFin",
  },
  description:
    "MyFin — مدیریت مالی شخصی؛ تراکنش‌ها، پرداخت‌ها، بودجه، اهداف و سرمایه‌گذاری در یک داشبورد فارسی.",
  applicationName: "MyFin",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "MyFin",
    statusBarStyle: "black-translucent",
  },
  formatDetection: { telephone: false, email: false, address: false },
  // Next emits the modern tag; iOS still reads the legacy Apple one.
  other: { "apple-mobile-web-app-capable": "yes" },
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
  },
};

export const viewport: Viewport = {
  themeColor: "#101A36",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const context = await getOptionalUser();
  const user = context?.user;
  const plan: PlanName = user
    ? (await getEntitlements(user.id, user.role)).entitlements.plan
    : "FREE";
  const settings = user
    ? await prisma.userSettings.findUnique({
        where: { userId: user.id },
      })
    : null;
  const themeName = effectiveTheme(plan, (settings?.themeName as ThemeName) ?? "ocean");
  const themeMode = effectiveThemeMode(plan, (settings?.themeMode as ThemeMode) ?? "light");

  return (
    <html lang="fa" dir="rtl" className={vazirmatn.variable} data-theme={themeName} data-mode={themeMode}>
      <body>
        {/* The install event can fire before React hydrates; capture it in the
            document as early as possible so the banner can use it later. */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              "window.addEventListener('beforeinstallprompt',function(e){e.preventDefault();window.__myfinInstallPrompt=e;window.dispatchEvent(new Event('myfin-install-available'));});",
          }}
        />
        <PwaProvider />
        <ToastProvider>
          <ThemeApplier theme={themeName} mode={themeMode} />
          <CoachProvider>{children}</CoachProvider>
        </ToastProvider>
      </body>
    </html>
  );
}
