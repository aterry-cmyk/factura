"use client";

import { useEffect } from "react";

/** Tells the business the client opened the page: once it has been on screen for a moment. */
export function SeenBeacon({ token }: { token: string }) {
  useEffect(() => {
    let timer: number | undefined;
    let sent = false;
    const arm = () => {
      if (sent || document.visibilityState !== "visible") return;
      timer = window.setTimeout(() => {
        sent = true;
        void fetch(`/i/${token}/seen`, { method: "POST", keepalive: true }).catch(() => {});
      }, 1500);
    };
    const onVis = () => (document.visibilityState === "visible" ? arm() : window.clearTimeout(timer));
    arm();
    document.addEventListener("visibilitychange", onVis);
    return () => { window.clearTimeout(timer); document.removeEventListener("visibilitychange", onVis); };
  }, [token]);
  return null;
}
