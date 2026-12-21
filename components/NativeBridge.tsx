"use client";

import { useEffect } from "react";

// Inside the iPhone/Android app (Capacitor, mobile/), the native layer is on window.Capacitor. This
// marks the page as running in the app, sets the status bar to match the top bar, gives a light tap
// of feedback on main buttons, and sends links to other sites (WhatsApp, Stripe, the client's page)
// to the phone's own apps. In a browser it does nothing.
type Plugins = {
  StatusBar?: { setStyle(o: { style: "DARK" | "LIGHT" }): Promise<void>; setBackgroundColor?(o: { color: string }): Promise<void> };
  Haptics?: { impact(o: { style: "LIGHT" | "MEDIUM" }): Promise<void> };
};
type Cap = { isNativePlatform?: () => boolean; getPlatform?: () => string; Plugins?: Plugins };

export function NativeBridge() {
  useEffect(() => {
    const cap = (window as unknown as { Capacitor?: Cap }).Capacitor;
    if (!cap?.isNativePlatform?.()) return;
    document.documentElement.classList.add("native", `native-${cap.getPlatform?.() ?? "app"}`);
    const p = cap.Plugins ?? {};
    // Light text on Loro's dark top bar.
    p.StatusBar?.setStyle({ style: "DARK" }).catch(() => {});
    p.StatusBar?.setBackgroundColor?.({ color: "#0f1d16" }).catch(() => {});
    const onClick = (e: MouseEvent) => {
      const el = (e.target as HTMLElement | null)?.closest?.(".btn.primary, .mic");
      if (el) p.Haptics?.impact({ style: "LIGHT" }).catch(() => {});
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);
  return null;
}
