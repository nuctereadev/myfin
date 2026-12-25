import type { Metadata, Viewport } from "next";
import { Vazirmatn } from "next/font/google";
import { ToastProvider } from "@/components/providers/ToastProvider";
import { ThemeApplier } from "@/components/providers/ThemeApplier";
import { CoachProvider } from "@/components/coach/CoachProvider";
import ErrorReporter from "@/components/ErrorReporter";
import "@/app/globals.css";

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
    "MyFin — مدیریت مالی شخصی؛ نسخه آفلاین اندروید با دیتابیس محلی رمزگذاری‌شده.",
  applicationName: "MyFin",
  formatDetection: { telephone: false, email: false, address: false },
};

export const viewport: Viewport = {
  themeColor: "#101A36",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
};

export default function MobileRootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="fa"
      dir="rtl"
      className={vazirmatn.variable}
      data-theme="ocean"
      data-mode="light"
    >
      <body>
        <ToastProvider>
          <ThemeApplier theme="ocean" mode="light" />
          <ErrorReporter />
          <CoachProvider>{children}</CoachProvider>
        </ToastProvider>
      </body>
    </html>
  );
}
