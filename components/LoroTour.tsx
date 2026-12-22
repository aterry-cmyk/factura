"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { PlanId } from "@/lib/plans";
import type { Lang } from "@/lib/types";

// Loro's first-time guide, after the first sign-in: Loro pops up and points at what matters for the
// plan they have. Seen once (users.tour_done_at); "Ver el recorrido" in Más plays it again.

type Stop = { es: string; en: string; target?: string; cta?: { href: string; es: string; en: string } };

function stopsFor(plan: PlanId, whatsapp: boolean): Stop[] {
  const s: Stop[] = [
    { es: "¡Hola! Soy Loro. Te enseño la app en un minuto.", en: "Hi! I'm Loro. Let me show you around in a minute." },
    { es: "Este es tu micrófono. Escoge factura o estimado, tócalo y dime el trabajo como se lo dirías a tu cliente.", en: "This is your microphone. Pick invoice or estimate, tap it and tell me the job the way you'd tell your client.", target: ".rail-mic" },
    { es: "En Facturas ves lo que te deben y lo que ya cobraste.", en: "Invoices shows what you're owed and what's been paid.", target: '.rail a[href^="/documents"]' },
  ];
  if (plan === "crm" || plan === "trial" || plan === "comped")
    s.push({ es: "En Proyectos van tus estimados. Cuando el cliente acepta, se vuelve proyecto con sus pagos por etapas.", en: "Projects holds your estimates. When the client accepts, it becomes a project paid in stages.", target: '.rail a[href="/projects"]' });
  else s.push({ es: "Tus estimados esperan respuesta en Proyectos.", en: "Your estimates wait for an answer in Projects.", target: '.rail a[href="/projects"]' });
  s.push({ es: "En Más están tus clientes, precios, equipo y ajustes.", en: "More has your clients, prices, team and settings.", target: '.rail a[href="/more"]' });
  if (whatsapp)
    s.push({ es: "Pediste Loro en WhatsApp. Conéctalo cuando quieras en Ajustes.", en: "You asked for Loro on WhatsApp. Connect it whenever you like in Settings.", cta: { href: "/settings#whatsapp", es: "Conectar WhatsApp", en: "Connect WhatsApp" } });
  return s;
}

export function LoroTour({ lang, plan, whatsapp }: { lang: Lang; plan: PlanId; whatsapp: boolean }) {
  const es = lang === "es";
  const stops = stopsFor(plan, whatsapp);
  const [i, setI] = useState(0);
  const [open, setOpen] = useState(true);
  const [box, setBox] = useState<DOMRect | null>(null);
  const stop = stops[i];

  useEffect(() => {
    const measure = () => {
      const el = stop.target ? document.querySelector(stop.target) : null;
      setBox(el ? el.getBoundingClientRect() : null);
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [stop.target]);

  async function close() {
    setOpen(false);
    await fetch("/api/account/tour", { method: "POST" }).catch(() => null);
  }
  if (!open) return null;
  const last = i === stops.length - 1;
  return (
    <div className="tour-lo" role="dialog" aria-modal="true" aria-label={es ? "Loro te enseña la app" : "Loro shows you the app"} data-testid="loro-tour">
      {box && <span className="tour-lo-spot" style={{ top: box.top - 6, left: box.left - 6, width: box.width + 12, height: box.height + 12 }} />}
      <div className="tour-lo-card">
        <video src="/brand/loro-hola.mp4" poster="/brand/loro-hola.jpg" autoPlay muted loop playsInline aria-hidden="true" />
        <div>
          <p>{es ? stop.es : stop.en}</p>
          <div className="tour-lo-dots" aria-hidden="true">{stops.map((_, j) => <i key={j} className={j === i ? "on" : ""} />)}</div>
          <div className="row">
            <button type="button" className="btn small ghost" onClick={close}>{es ? "Saltar" : "Skip"}</button>
            {stop.cta && <Link className="btn small" href={stop.cta.href} onClick={close}>{es ? stop.cta.es : stop.cta.en}</Link>}
            <button type="button" className="btn small primary" onClick={() => (last ? close() : setI(i + 1))} data-testid="tour-next">
              {last ? (es ? "¡Entendido!" : "Got it!") : es ? "Siguiente" : "Next"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
