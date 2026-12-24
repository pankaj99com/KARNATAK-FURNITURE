"use client";

import { useEffect, useState } from "react";
import { useT } from "./LangProvider";

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

const DISMISS_KEY = "pwa-install-dismissed";

/**
 * Registers the service worker and offers "Install app":
 * Android/desktop Chrome/Edge → native install prompt; iPhone/iPad Safari → Add to Home Screen steps.
 */
export function InstallApp({ appName, variant = "banner" }: { appName: string; variant?: "banner" | "sidebar" }) {
  const [deferred, setDeferred] = useState<InstallEvent | null>(null);
  const [ios, setIos] = useState(false);
  const [showIosHelp, setShowIosHelp] = useState(false);
  const [hidden, setHidden] = useState(true);
  const t = useT();

  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
    const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    if (standalone) return;
    const dismissed = localStorage.getItem(DISMISS_KEY) === "1";
    const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    if (isIos) {
      setIos(true);
      setHidden(dismissed && variant === "banner");
    }
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setDeferred(e as InstallEvent);
      setHidden(dismissed && variant === "banner");
    };
    const onInstalled = () => {
      setDeferred(null);
      setHidden(true);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, [variant]);

  if (hidden || (!deferred && !ios)) return null;

  const install = async () => {
    if (deferred) {
      await deferred.prompt();
      const { outcome } = await deferred.userChoice;
      if (outcome === "accepted") setHidden(true);
      setDeferred(null);
    } else setShowIosHelp((v) => !v);
  };
  const dismiss = () => {
    localStorage.setItem(DISMISS_KEY, "1");
    setHidden(true);
  };

  if (variant === "sidebar")
    return (
      <div className="px-3 pb-2">
        <button type="button" onClick={install} className="w-full rounded-md bg-accent px-3 py-2.5 text-left text-sm font-semibold text-white">
          📲 {t("Install app")}
        </button>
        {showIosHelp && <IosSteps appName={appName} dark />}
      </div>
    );

  return (
    <div className="no-print mb-4 rounded-lg border border-brand/30 bg-white p-3 text-sm shadow-sm" role="region" aria-label="Install app">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>
          <strong>Install {appName}</strong> on this phone for one-tap access, full screen.
        </span>
        <span className="flex gap-2">
          <button type="button" onClick={install} className="btn">
            {t("Install app")}
          </button>
          <button type="button" onClick={dismiss} className="btn-secondary" aria-label="Dismiss install suggestion">
            {t("Not now")}
          </button>
        </span>
      </div>
      {showIosHelp && <IosSteps appName={appName} />}
    </div>
  );
}

function IosSteps({ appName, dark }: { appName: string; dark?: boolean }) {
  return (
    <ol className={`mt-2 list-decimal space-y-1 pl-5 text-sm ${dark ? "text-white/90" : "text-slate-700"}`}>
      <li>Open this page in Safari.</li>
      <li>
        Tap the <strong>Share</strong> button (square with an arrow).
      </li>
      <li>
        Choose <strong>Add to Home Screen</strong>, then <strong>Add</strong>. {appName} appears on your home screen.
      </li>
    </ol>
  );
}
