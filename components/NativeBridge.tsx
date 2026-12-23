"use client";

import { useEffect, useLayoutEffect } from "react";
import { appLinkPath } from "@/lib/app-link";
import { EMBEDDED_CLASS, isEmbeddedUA } from "@/lib/embedded";

// Inside the iPhone/Android app (Capacitor, mobile/), the native layer is on window.Capacitor. This
// marks the page as running in the app, sets the status bar to match the top bar, gives a light tap
// of feedback on main buttons, and sends links to other sites (WhatsApp, Stripe, the client's page)
// to the phone's own apps. In a browser it does nothing.
type Plugins = {
  StatusBar?: { setStyle(o: { style: "DARK" | "LIGHT" }): Promise<void>; setBackgroundColor?(o: { color: string }): Promise<void> };
  Haptics?: { impact(o: { style: "LIGHT" | "MEDIUM" }): Promise<void> };
  App?: {
    addListener(event: "appUrlOpen", cb: (e: { url: string }) => void): Promise<{ remove(): void }> | { remove(): void };
    getLaunchUrl?(): Promise<{ url?: string } | undefined>;
  };
};
type Cap = { isNativePlatform?: () => boolean; getPlatform?: () => string; Plugins?: Plugins };

export function NativeBridge() {
  // Inside the native app's web view (lib/embedded.ts): the script in <head> already marked the page
  // before the first paint; this puts the mark back if React ever rebuilds <html> (it does in development).
  useLayoutEffect(() => {
    if (isEmbeddedUA(navigator.userAgent)) document.documentElement.classList.add(EMBEDDED_CLASS);
  }, []);
  useEffect(() => {
    const cap = (window as unknown as { Capacitor?: Cap }).Capacitor;
    if (!cap?.isNativePlatform?.()) return;
    document.documentElement.classList.add("native", `native-${cap.getPlatform?.() ?? "app"}`);
    const p = cap.Plugins ?? {};
    // iPhone: the page runs under the status bar, behind Loro's dark top bar → light text.
    // Android keeps its own light status bar strip above the page → dark text (the app check showed
    // white text on it, unreadable).
    const android = cap.getPlatform?.() === "android";
    // The top bar is light now (dark in dark mode): dark status-bar text on light, light on dark.
    const dark = window.matchMedia("(prefers-color-scheme: dark)");
    const setBar = () => p.StatusBar?.setStyle({ style: dark.matches ? "DARK" : "LIGHT" }).catch(() => {});
    setBar();
    dark.addEventListener?.("change", setBar);
    void android;
    const onClick = (e: MouseEvent) => {
      const el = (e.target as HTMLElement | null)?.closest?.(".btn.primary, .mic, .talkcard, .ch-talk, .ch-send, .rail-mic, .vm-orb, .vm-btn.big");
      if (el) p.Haptics?.impact({ style: "LIGHT" }).catch(() => {});
    };
    document.addEventListener("click", onClick, true);
    // loroai://open/<path> links open that page of Loro here.
    const go = (url?: string) => {
      const path = url ? appLinkPath(url) : null;
      if (path && path !== location.pathname + location.search) location.assign(path);
    };
    p.App?.getLaunchUrl?.().then((r) => go(r?.url)).catch(() => {});
    let sub: { remove(): void } | undefined;
    Promise.resolve(p.App?.addListener("appUrlOpen", (e) => go(e.url))).then((s) => (sub = s ?? undefined)).catch(() => {});
    return () => {
      document.removeEventListener("click", onClick, true);
      dark.removeEventListener?.("change", setBar);
      sub?.remove();
    };
  }, []);
  return null;
}
