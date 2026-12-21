"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import type { Lang } from "@/lib/types";

// The demo's guided tour: a card that walks through Loro's main parts, page by page, with the part
// it talks about lit up. Its place is kept in sessionStorage, so it survives the page changes it makes.
// Shown only in the demo deployment (Header mounts it when NEXT_PUBLIC_LORO_DEMO is "1").

const KEY = "loro-demo-tour";
export const TOUR_EVENT = "loro:tour";
type Ids = { invoiceId: string | null; estimateId: string | null; projectId: string | null };
type Step = { path: (ids: Ids) => string | null; sel: string; es: [string, string]; en: [string, string] };

export const TOUR: Step[] = [
  { path: () => "/", sel: '[data-testid="mic"]',
    es: ["Háblale a Loro", "Toca el micrófono y di el trabajo, por ejemplo: «Factura para Juan, pinté la cocina, $2,200». Loro la escribe y tú la revisas antes de que salga. También puedes escribir, o empezar con una foto o con planos."],
    en: ["Talk to Loro", "Tap the microphone and say the job, like: “Invoice for Juan, painted the kitchen, $2,200.” Loro writes it, and you check it before anything goes out. You can also type, or start from a photo or a set of plans."] },
  { path: () => "/documents", sel: '[data-testid="totals"]',
    es: ["Tu dinero de un vistazo", "Lo que te deben, lo que cobraste este mes y los estimados abiertos. Más abajo: facturas vencidas y quién te debe más."],
    en: ["Your money at a glance", "What you're owed, what came in this month and your open estimates. Further down: overdue invoices and who owes you the most."] },
  { path: (i) => (i.invoiceId ? `/documents/${i.invoiceId}` : null), sel: '[data-testid="send-sms"]',
    es: ["Envíala por mensaje o correo", "Un toque y tu cliente recibe la factura con un enlace para pagar. Pruébalo: en la demo no se envía nada. «Ver como lo ve tu cliente» abre su página."],
    en: ["Send it by text or email", "One tap and your client gets the invoice with a link to pay. Try it: in the demo nothing is really sent. “See it as your client does” opens their page."] },
  { path: (i) => (i.estimateId ? `/documents/${i.estimateId}` : null), sel: '[data-testid="doc"]',
    es: ["Estimados que se vuelven facturas", "Mandas el estimado igual. Cuando el cliente dice que sí, un toque lo convierte en factura."],
    en: ["Estimates that become invoices", "Send an estimate the same way. When the client says yes, one tap turns it into an invoice."] },
  { path: () => "/estimator", sel: "main",
    es: ["Estimados con una foto", "Escoge el cuarto y toma una foto con tu cliente. Loro sugiere el trabajo y arma el estimado con precios que tú confirmas."],
    en: ["Estimates from a photo", "Pick the room and take a photo with your client. Loro suggests the work and builds the estimate with prices you confirm."] },
  { path: (i) => (i.projectId ? `/projects/${i.projectId}` : null), sel: '[data-testid="project-tabs"]',
    es: ["Los trabajos grandes son proyectos", "La remodelación del baño de Ana: el contrato, los hitos y lo que paga cada uno. El anticipo ya está cobrado."],
    en: ["Big jobs become projects", "Ana's bathroom remodel: the contract, the milestones and what each one pays. The deposit is already paid."] },
  { path: (i) => (i.projectId ? `/projects/${i.projectId}?tab=avance` : null), sel: '[data-testid="milestone"]',
    es: ["Cobra mientras avanzas", "Marca los pasos y sube fotos. Cuando los pasos de un hito están listos, lo facturas con un toque."],
    en: ["Get paid as the work moves", "Tick off steps and add photos. When a milestone's steps are done, bill it with one tap."] },
  { path: (i) => (i.projectId ? `/projects/${i.projectId}?tab=cambios` : null), sel: '[data-testid="change-orders"]',
    es: ["Cambios con firma", "El trabajo extra tiene precio antes de empezar. Ana ya aprobó el nicho de la ducha; la mampara espera su firma."],
    en: ["Change orders, signed", "Extra work gets a price before it starts. Ana already approved the shower niche; the glass door is waiting for her signature."] },
  { path: (i) => (i.projectId ? `/projects/${i.projectId}?tab=dinero` : null), sel: '[data-testid="pnl-card"]',
    es: ["La ganancia de cada trabajo", "Lo que pensabas gastar contra lo que llevas gastado, y el margen hasta hoy."],
    en: ["Profit on every job", "What you planned to spend against what you've spent, and the margin so far."] },
  { path: () => "/clients", sel: "main",
    es: ["Todos tus clientes", "Quién pagó y quién todavía debe, con sus proyectos y documentos."],
    en: ["All your clients", "Who has paid and who still owes, with their projects and documents."] },
  { path: () => "/", sel: ".tb-loro",
    es: ["Pregúntale a Loro", "Loro está en cada página. Prueba: «¿Quién me debe todavía?». Responde con tus propios números."],
    en: ["Ask Loro anything", "Loro is on every page. Try: “Who still owes me?” It answers from your own records."] },
];

const read = (): number | null => {
  try { const v = sessionStorage.getItem(KEY); return v === null ? null : Number(v); } catch { return null; }
};
const write = (n: number | null) => {
  try { if (n === null) sessionStorage.removeItem(KEY); else sessionStorage.setItem(KEY, String(n)); } catch {}
};

export function DemoTour({ lang }: { lang: Lang }) {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const [step, setStep] = useState<number | null>(null);
  const [ids, setIds] = useState<Ids | null>(null);
  const [box, setBox] = useState<DOMRect | null>(null);
  const es = lang === "es";
  const here = pathname + (search.toString() ? `?${search.toString()}` : "");

  useEffect(() => {
    const start = () => { write(0); setStep(0); };
    const t = window.setTimeout(() => setStep(read()), 0);
    window.addEventListener(TOUR_EVENT, start);
    return () => { window.clearTimeout(t); window.removeEventListener(TOUR_EVENT, start); };
  }, []);

  useEffect(() => {
    if (step === null || ids) return;
    let live = true;
    fetch("/api/demo/ids").then((r) => (r.ok ? r.json() : null)).then((v: Ids | null) => {
      if (live) setIds(v ?? { invoiceId: null, estimateId: null, projectId: null });
    }).catch(() => { if (live) setIds({ invoiceId: null, estimateId: null, projectId: null }); });
    return () => { live = false; };
  }, [step, ids]);

  const target = step !== null && step < TOUR.length && ids ? TOUR[step].path(ids) : null;

  // Off to the step's page if we're not there yet; a step whose page doesn't exist is skipped.
  useEffect(() => {
    if (step === null || step >= TOUR.length || !ids) return;
    if (target === null) { const next = step + 1; write(next); const t = window.setTimeout(() => setStep(next), 0); return () => window.clearTimeout(t); }
    if (target !== here) router.push(target);
  }, [step, ids, target, here, router]);

  const locate = useCallback(() => {
    if (step === null || step >= TOUR.length || target !== here) { setBox(null); return; }
    const el = document.querySelector(TOUR[step].sel);
    if (!el) { setBox(null); return; }
    const r = el.getBoundingClientRect();
    setBox(r.width && r.height ? r : null);
  }, [step, target, here]);

  useLayoutEffect(() => {
    if (step === null) return;
    let tries = 0;
    const id = window.setInterval(() => {
      tries++;
      const el = step < TOUR.length && target === here ? document.querySelector(TOUR[step].sel) : null;
      if (el && tries === 1) el.scrollIntoView({ block: "center", behavior: "smooth" });
      locate();
      if (tries > 40) window.clearInterval(id);
    }, 150);
    window.addEventListener("resize", locate);
    window.addEventListener("scroll", locate, true);
    return () => { window.clearInterval(id); window.removeEventListener("resize", locate); window.removeEventListener("scroll", locate, true); };
  }, [step, target, here, locate]);

  if (step === null) return null;
  const go = (n: number | null) => { write(n); setBox(null); setStep(n); };
  const done = step >= TOUR.length;
  const [title, body] = done
    ? (es ? ["Ese es el recorrido", "Todo aquí es tuyo para probar: crea una factura, marca un paso, pregúntale a Loro. «Reiniciar» deja la demo como estaba."]
          : ["That's the tour", "Everything here is yours to try: make an invoice, tick a step, ask Loro. “Reset” puts the demo back the way it was."])
    : TOUR[step][es ? "es" : "en"];
  const pad = 8;
  const spot = box && !done ? { top: box.top - pad, left: box.left - pad, width: box.width + pad * 2, height: box.height + pad * 2 } : null;
  const below = spot ? spot.top + spot.height + 220 < window.innerHeight : true;
  const cardStyle = spot
    ? { top: below ? Math.min(spot.top + spot.height + 14, window.innerHeight - 240) : Math.max(12, spot.top - 14 - 200), left: Math.max(12, Math.min(spot.left, window.innerWidth - 392)) }
    : undefined;

  return (
    <div className="tour" role="dialog" aria-live="polite" aria-label={es ? "Recorrido guiado" : "Guided tour"}>
      {spot ? <div className="tour-spot" style={spot} /> : <div className="tour-dim" />}
      <div className={`tour-card${spot ? "" : " center"}`} style={cardStyle}>
        <p className="tour-count">{done ? (es ? "Listo" : "Done") : `${step + 1} / ${TOUR.length}`}</p>
        <h3>{title}</h3>
        <p>{body}</p>
        <div className="tour-actions">
          {!done && step > 0 && <button className="btn small" onClick={() => go(step - 1)}>{es ? "Atrás" : "Back"}</button>}
          <button className="btn small" onClick={() => go(null)}>{done ? (es ? "Cerrar" : "Close") : (es ? "Salir" : "Skip")}</button>
          {!done && <button className="btn small primary" onClick={() => go(step + 1)}>{step === TOUR.length - 1 ? (es ? "Terminar" : "Finish") : (es ? "Siguiente" : "Next")}</button>}
        </div>
      </div>
    </div>
  );
}
