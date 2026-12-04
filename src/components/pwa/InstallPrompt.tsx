"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Download, Share, X } from "lucide-react";

const DISMISS_KEY = "myfin.install.dismissedAt";
const INSTALLED_KEY = "myfin.install.installed";
/** A dismissal hides the prompt for a month instead of forever. */
const SNOOZE_MS = 30 * 24 * 60 * 60 * 1000;
/** Give the page a moment before covering part of it. */
const REVEAL_DELAY = 2500;

interface InstallEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

type Mode = "native" | "ios" | null;

export function InstallPrompt() {
  const [mode, setMode] = useState<Mode>(null);
  const [visible, setVisible] = useState(false);
  const [pending, setPending] = useState(false);
  const promptRef = useRef<InstallEvent | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone ===
        true;
    if (standalone) return;
    if (localStorage.getItem(INSTALLED_KEY) === "1") return;

    const dismissedAt = Number(localStorage.getItem(DISMISS_KEY) ?? 0);
    if (dismissedAt && Date.now() - dismissedAt < SNOOZE_MS) return;

    const ua = window.navigator.userAgent;
    const isIOS = /iphone|ipad|ipod/i.test(ua);
    const isSafari = /safari/i.test(ua) && !/crios|fxios|chrome|android/i.test(ua);

    const reveal = (next: Mode) => {
      setMode(next);
      timerRef.current = window.setTimeout(
        () => setVisible(true),
        REVEAL_DELAY,
      );
    };

    const onBeforeInstall = (event: Event) => {
      // Keep the event so our own button can trigger the native prompt.
      event.preventDefault();
      promptRef.current = event as InstallEvent;
      reveal("native");
    };

    const onInstalled = () => {
      localStorage.setItem(INSTALLED_KEY, "1");
      setVisible(false);
      setMode(null);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);

    // The inline script in the root layout may have captured the event before
    // hydration; use that copy when it exists.
    const early = (
      window as Window & { __myfinInstallPrompt?: InstallEvent }
    ).__myfinInstallPrompt;
    if (early) {
      promptRef.current = early;
      reveal("native");
    }

    // Safari on iOS never fires beforeinstallprompt; show the manual steps.
    if (isIOS && isSafari) reveal("ios");

    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, []);

  const dismiss = useCallback(() => {
    localStorage.setItem(DISMISS_KEY, String(Date.now()));
    setVisible(false);
    setMode(null);
  }, []);

  const install = useCallback(async () => {
    const event = promptRef.current;
    if (!event) return;
    setPending(true);
    try {
      await event.prompt();
      const choice = await event.userChoice;
      promptRef.current = null;
      if (choice.outcome === "accepted") {
        // The browser installs asynchronously; remember it so the banner never
        // comes back even before `appinstalled` lands.
        localStorage.setItem(INSTALLED_KEY, "1");
        setVisible(false);
        setMode(null);
      } else {
        dismiss();
      }
    } catch (error) {
      console.error("[pwa] install prompt failed", error);
      dismiss();
    } finally {
      setPending(false);
    }
  }, [dismiss]);

  if (!visible || !mode) return null;

  return (
    <div className="install-prompt" role="dialog" aria-label="نصب MyFin">
      <span className="install-prompt-ic" aria-hidden="true">
        {mode === "ios" ? <Share /> : <Download />}
      </span>
      <div className="install-prompt-body">
        <b>MyFin را نصب کن</b>
        <small>
          {mode === "ios"
            ? "در Safari روی دکمهٔ اشتراک‌گذاری بزن و «افزودن به صفحهٔ اصلی» را انتخاب کن."
            : "مثل یک اپ واقعی باز می‌شود؛ سریع‌تر و بدون نوار مرورگر."}
        </small>
      </div>
      {mode === "ios" ? (
        <button type="button" className="btn sm install-prompt-go" onClick={dismiss}>
          متوجه شدم
        </button>
      ) : (
        <button
          type="button"
          className="btn sm install-prompt-go"
          disabled={pending}
          onClick={install}
        >
          {pending ? "در حال نصب…" : "نصب MyFin"}
        </button>
      )}
      <button
        type="button"
        className="install-prompt-x"
        onClick={dismiss}
        aria-label="بعداً"
      >
        <X />
      </button>
    </div>
  );
}
