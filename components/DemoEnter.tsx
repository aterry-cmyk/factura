"use client";

import { useState } from "react";
import type { Lang } from "@/lib/types";

// The demo's front door: one click gives the visitor their own copy of a sample business, in the
// language they pick, and starts the guided tour. No email, no password.
export function DemoEnter({ lang }: { lang: Lang }) {
  const [busy, setBusy] = useState<Lang | null>(null);
  const [error, setError] = useState("");
  const es = lang === "es";

  async function go(l: Lang) {
    setBusy(l);
    setError("");
    const res = await fetch("/api/demo/start", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lang: l }) }).catch(() => null);
    if (!res?.ok) {
      setBusy(null);
      setError(res?.status === 429
        ? (es ? "Mucha gente está probando la demo ahora. Inténtalo en unos minutos." : "A lot of people are trying the demo right now. Try again in a few minutes.")
        : (es ? "No se pudo abrir la demo. Inténtalo otra vez." : "The demo couldn't open. Please try again."));
      return;
    }
    try { sessionStorage.setItem("loro-demo-tour", "0"); } catch {}
    window.location.assign("/");
  }

  return (
    <div className="demo-enter">
      <p className="demo-enter-badge">Demo</p>
      <h1>{es ? "Prueba Loro con un negocio de ejemplo" : "Try Loro with a sample business"}</h1>
      <p className="lede">
        {es
          ? "Entras como José Hernández, dueño de Pintura Hernández: clientes, facturas, estimados y una remodelación en marcha. Todo es tuyo para probar; nada se envía a nadie."
          : "You'll be José Hernández, owner of Pintura Hernández: clients, invoices, estimates and a remodel under way. Everything is yours to try; nothing is sent to anyone."}
      </p>
      <div className="demo-enter-buttons">
        <button className="btn primary" onClick={() => go("en")} disabled={busy !== null} aria-busy={busy === "en" || undefined}>
          {busy === "en" ? "Opening…" : "Enter the demo in English"}
        </button>
        <button className="btn" onClick={() => go("es")} disabled={busy !== null} aria-busy={busy === "es" || undefined}>
          {busy === "es" ? "Abriendo…" : "Entrar a la demo en español"}
        </button>
      </div>
      {error && <p className="msg bad" role="alert">{error}</p>}
      <ul className="demo-enter-notes">
        <li>{es ? "Un recorrido guiado te muestra cada parte." : "A guided tour shows you each part."}</li>
        <li>{es ? "Tu copia es privada; nadie más la ve." : "Your copy is private; nobody else sees it."}</li>
        <li>{es ? "«Reiniciar» la deja como estaba." : "“Reset” puts it back the way it was."}</li>
      </ul>
    </div>
  );
}
