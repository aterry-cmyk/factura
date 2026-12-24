"use client";

import Link from "next/link";
import { useState } from "react";
import type { Lang } from "@/lib/types";

/** Help in "Más": see Loro's guide again, write to support, the terms, sign out. */
export function MoreActions({ lang }: { lang: Lang }) {
  const es = lang === "es";
  const [busy, setBusy] = useState<string | null>(null);
  async function tour() {
    setBusy("tour");
    await fetch("/api/account/tour", { method: "DELETE" }).catch(() => null);
    window.location.href = "/";
  }
  async function signOut() {
    setBusy("out");
    await fetch("/api/logout", { method: "POST" }).catch(() => null);
    window.location.href = "/login";
  }
  const chev = <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>;
  const ic = (d: string, bg: string, fg: string) => (
    <span className="mo-ic" style={{ background: bg }}>
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke={fg} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
    </span>
  );
  return (
    <ul>
      <li>
        <button type="button" onClick={tour} disabled={busy !== null} aria-busy={busy === "tour" || undefined} data-testid="more-tour">
          {ic("M4 20l4-16 4 10 3-5 5 11z", "#fff4d6", "#b07800")}
          <span className="mo-txt"><b>{es ? "Ver el recorrido" : "See the guide again"}</b><small>{es ? "Loro te enseña la app" : "Loro shows you the app"}</small></span>
          <span className="mo-end">{chev}</span>
        </button>
      </li>
      <li>
        <Link href="/support" data-testid="more-support">
          {ic("M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14 M12 17.5h.01", "#e7f0ff", "#2f5bd3")}
          <span className="mo-txt"><b>{es ? "Soporte" : "Support"}</b><small>{es ? "Cuéntanos qué pasó y te respondemos" : "Tell us what happened and we'll answer"}</small></span>
          <span className="mo-end">{chev}</span>
        </Link>
      </li>
      <li>
        <Link href={es ? "/terms" : "/terms?lang=en"} data-testid="more-terms">
          {ic("M7 3h7l5 5v13H7z M14 3v5h5 M10 13h6 M10 17h6", "#f1ecdf", "#5d6b62")}
          <span className="mo-txt"><b>{es ? "Términos y privacidad" : "Terms and privacy"}</b><small>{es ? "Las reglas de Loro y tus datos" : "Loro's rules and your data"}</small></span>
          <span className="mo-end">{chev}</span>
        </Link>
      </li>
      <li>
        <button type="button" onClick={signOut} disabled={busy !== null} aria-busy={busy === "out" || undefined}>
          {ic("M15 4h4v16h-4 M10 8l-4 4 4 4 M6 12h10", "#ffe4e4", "#b3261e")}
          <span className="mo-txt"><b>{es ? "Cerrar sesión" : "Sign out"}</b><small>{es ? "Salir de Loro en este aparato" : "Leave Loro on this device"}</small></span>
          <span className="mo-end">{chev}</span>
        </button>
      </li>
    </ul>
  );
}
