"use client";

import { useEffect } from "react";

// Inside the iPhone app: asks once for notifications and gives the phone's push token to Loro, so it
// can say "Juan opened your invoice" or "Ana paid". Tapping a notification opens that document.
// In a browser, or before the app build that has push, it does nothing.
type Listener = { remove(): void };
type PushPlugin = {
  checkPermissions(): Promise<{ receive: string }>;
  requestPermissions(): Promise<{ receive: string }>;
  register(): Promise<void>;
  addListener(event: "registration", cb: (t: { value: string }) => void): Promise<Listener>;
  addListener(event: "pushNotificationActionPerformed", cb: (a: { notification: { data?: { url?: unknown } } }) => void): Promise<Listener>;
};
type Cap = { isNativePlatform?: () => boolean; getPlatform?: () => string; Plugins?: { PushNotifications?: PushPlugin } };

export const PUSH_TOKEN_KEY = "loro:push-token";

export function PushSetup() {
  useEffect(() => {
    const cap = (window as unknown as { Capacitor?: Cap }).Capacitor;
    const push = cap?.Plugins?.PushNotifications;
    if (!cap?.isNativePlatform?.() || cap.getPlatform?.() !== "ios" || !push) return;
    const subs: Listener[] = [];
    let gone = false;
    (async () => {
      subs.push(await push.addListener("registration", (t) => {
        const token = t.value.toLowerCase();
        if (localStorage.getItem(PUSH_TOKEN_KEY) === token && sessionStorage.getItem(PUSH_TOKEN_KEY)) return;
        void fetch("/api/push/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }) })
          .then((r) => { if (r.ok) { localStorage.setItem(PUSH_TOKEN_KEY, token); sessionStorage.setItem(PUSH_TOKEN_KEY, "1"); } })
          .catch(() => {});
      }));
      subs.push(await push.addListener("pushNotificationActionPerformed", (a) => {
        const url = a.notification.data?.url;
        // Only Loro's own pages.
        if (typeof url === "string" && /^\/[\w\-/?=&.]*$/.test(url) && !url.startsWith("//")) location.assign(url);
      }));
      if (gone) return;
      let { receive } = await push.checkPermissions();
      if (receive === "prompt" || receive === "prompt-with-rationale") receive = (await push.requestPermissions()).receive;
      if (receive === "granted") await push.register();
    })().catch(() => {});
    return () => { gone = true; subs.forEach((s) => s.remove()); };
  }, []);
  return null;
}
