"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { DemoTour, TOUR_EVENT } from "./DemoTour";
import { PushSetup, PUSH_TOKEN_KEY } from "./PushSetup";

const DEMO = process.env.NEXT_PUBLIC_LORO_DEMO === "1";
import { LoroDock } from "@/components/LoroDock";
import { dict } from "@/lib/i18n";
import type { Lang } from "@/lib/types";

export interface HeaderUser {
  name: string;
  email: string;
  isAdmin: boolean;
  business?: string;
}

const icon = {
  home: "M12 14a3 3 0 0 0 3-3V5a3 3 0 1 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11h-2z",
  docs: "M4 4h10l6 6v10a0 0 0 0 1 0 0H4z M14 4v6h6 M8 14h8 M8 17h5",
  dash: "M4 20V10 M10 20V4 M16 20v-7 M22 20H2",
  settings: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M4 21a8 8 0 0 1 16 0",
  admin: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z M9 12l2 2 4-4",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z M21 21l-4.3-4.3",
  spark: "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z",
  projects: "M3 7h6l2 2h10v11H3z M3 7V5h7l2 2 M8 14h8",
  tag: "M20 12l-8 8-9-9V4h7z M8 8h.01",
  people: "M16 11a4 4 0 1 0-8 0 4 4 0 0 0 8 0z M4 21a8 8 0 0 1 16 0 M19 8a3 3 0 1 1 0 .01",
  house: "M4 11 12 4l8 7v9h-5v-6H9v6H4z",
  more: "M5 12h.01 M12 12h.01 M19 12h.01",
  chat: "M4 5.5h16v10H9l-5 4z",
  // A receipt (torn bottom edge) for invoices, a clipboard for estimates: two shapes nobody mixes up.
  invoice: "M6 3h12v18l-3-2-3 2-3-2-3 2z M9.5 8h5 M9.5 12h5",
  estimate: "M9 3h6v3H9z M9 4.5H6V21h12V4.5h-3 M9 11h6 M9 15h4",
  burger: "M4 7h16 M4 12h16 M4 17h10",
  close: "M6 6l12 12 M18 6 6 18",
  plus: "M12 5v14 M5 12h14",
  phone: "M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1A16 16 0 0 1 4 5a1 1 0 0 1 1-1z",
  voice: "M12 14a3 3 0 0 0 3-3V5a3 3 0 1 0-6 0v6a3 3 0 0 0 3 3z M19 11a7 7 0 0 1-14 0 M12 18v3",
  calc: "M6 3h12v18H6z M9 7h6 M9 11h.01 M12 11h.01 M15 11h.01 M9 15h.01 M12 15h.01 M15 15h.01",
};

/** Which list the Facturas page shows (?kind=estimate is Estimados), read where the URL lives. */
function KindWatch({ onKind }: { onKind: (k: string | null) => void }) {
  const kind = useSearchParams().get("kind");
  useEffect(() => onKind(kind), [kind, onKind]);
  return null;
}
function Icon({ d, filled }: { d: string; filled?: boolean }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
      <path d={d} fill={filled ? "currentColor" : "none"} stroke={filled ? "none" : "currentColor"} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * The signed-in frame: a dark bar across the top (logo, business, search, account menu) and an icon
 * rail on the left, which becomes a bar along the bottom on phones.
 */
export function Header({ lang, user }: { lang: Lang; user: HeaderUser }) {
  const t = dict(lang);
  const es = lang === "es";
  const path = usePathname();
  const [busy, setBusy] = useState(false);
  const menu = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    if (menu.current) menu.current.open = false;
  }, [path]);
  useEffect(() => {
    function away(e: MouseEvent) {
      if (menu.current?.open && !menu.current.contains(e.target as Node)) menu.current.open = false;
      // Bottom sheets (<details class="sheet-pick">): a tap outside the sheet closes it.
      document.querySelectorAll<HTMLDetailsElement>("details.sheet-pick[open]").forEach((d) => {
        const t = e.target as Node;
        if (!d.querySelector(".bsheet")?.contains(t) && !d.querySelector("summary")?.contains(t)) d.open = false;
      });
    }
    document.addEventListener("click", away);
    return () => document.removeEventListener("click", away);
  }, []);

  async function switchLang() {
    setBusy(true);
    await fetch("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lang: es ? "en" : "es" }) });
    window.location.reload();
  }
  async function resetDemo() {
    if (!window.confirm(es ? "¿Dejar la demo como estaba? Se borra lo que cambiaste." : "Put the demo back the way it was? Your changes will be erased.")) return;
    setBusy(true);
    const res = await fetch("/api/demo/start", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reset: true, lang }) }).catch(() => null);
    window.location.href = res?.ok ? "/" : "/login";
  }
  async function signOut() {
    // This phone stops getting this business's notifications.
    const pushToken = localStorage.getItem(PUSH_TOKEN_KEY);
    if (pushToken) {
      await fetch("/api/push/register", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: pushToken }) }).catch(() => {});
      localStorage.removeItem(PUSH_TOKEN_KEY);
    }
    await fetch("/api/logout", { method: "POST" });
    window.location.href = "/login";
  }

  const [pending, setPending] = useState<string | null>(null);
  useEffect(() => {
    setPending(null);
  }, [path]);
  const [kind, setKind] = useState<string | null>(null);
  const here = (p: string) => (pending ? pending === p : section(p)) ? "page" : undefined;
  const initial = (user.name || user.email).trim().charAt(0).toUpperCase();
  // Four places and the microphone in the middle. Everything else (clients, estimator, prices,
  // team, settings, account) lives in "Más". Estimates live with Projects; Facturas is invoices.
  const more = ["/more", "/settings", "/account", "/admin"];
  const section = (p: string) =>
    p === "/" ? path === "/"
    : p === "invoices" ? path.startsWith("/documents") && kind !== "estimate"
    : p === "estimates" ? path.startsWith("/documents") && kind === "estimate"
    : p === "/more" ? more.some((m) => path.startsWith(m))
    : path.startsWith(p);
  // On phones the bar says where you are: a greeting on Home, the page's name elsewhere.
  const first = (user.name || "").trim().split(/\s+/)[0];
  const titles: [string, string, string][] = [
    ["/documents", kind === "estimate" ? "Estimados" : "Facturas", kind === "estimate" ? "Estimates" : "Invoices"], ["/projects/new", "Nuevo proyecto", "New project"], ["/projects", "Proyectos", "Projects"], ["/more", "Ajustes", "Settings"],
    ["/clients", "Clientes", "Clients"], ["/estimator", "Estimador", "Estimator"], ["/prices", "Precios", "Prices"],
    ["/settings", "Ajustes", "Settings"], ["/account", es ? "Mi cuenta" : "My account", "My account"], ["/admin", "Admin", "Admin"],
  ];
  const named = titles.find(([p]) => path.startsWith(p));
  const title = path === "/" ? (first ? `${es ? "Hola" : "Hi"}, ${first}` : "Loro AI") : named ? (es ? named[1] : named[2]) : user.business || "Loro AI";
  // On a section's own page the bar's title is the page title, so phones hide the page's repeat of it
  // (detail pages — a project, an invoice — keep theirs).
  const titled = ["/projects", "/projects/new", "/clients", "/more", "/settings", "/account", "/prices"].includes(path);
  useEffect(() => {
    if (titled) document.documentElement.dataset.titled = "";
    else delete document.documentElement.dataset.titled;
  }, [titled]);
  // Like Claude's app: four icons at the bottom, no words (the first-time tour explains them), and
  // everything else in the ☰ menu.
  const rail: { href: string; match: string; label: string; d: string }[] = [
    { href: "/", match: "/", label: es ? "Loro" : "Loro", d: icon.chat },
    { href: "/documents?kind=invoice", match: "invoices", label: es ? "Facturas" : "Invoices", d: icon.invoice },
    { href: "/documents?kind=estimate", match: "estimates", label: es ? "Estimados" : "Estimates", d: icon.estimate },
    { href: "/more", match: "/more", label: es ? "Ajustes" : "Settings", d: icon.settings },
  ];
  const [drawer, setDrawer] = useState(false);
  useEffect(() => setDrawer(false), [path]);
  useEffect(() => {
    if (!drawer) return;
    const close = (e: KeyboardEvent) => e.key === "Escape" && setDrawer(false);
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [drawer]);
  const drawerLinks: { href: string; label: string; d: string; admin?: boolean }[][] = [
    [
      { href: "/clients", label: es ? "Clientes" : "Clients", d: icon.people },
      { href: "/projects", label: es ? "Proyectos" : "Projects", d: icon.projects },
      { href: "/prices", label: es ? "Mis precios" : "My prices", d: icon.tag },
      { href: "/estimator", label: es ? "Estimador" : "Estimator", d: icon.calc },
    ],
    [
      { href: "/settings#whatsapp", label: es ? "WhatsApp y mensajes" : "WhatsApp and texts", d: icon.phone },
      { href: "/settings#voice", label: es ? "La voz de Loro" : "Loro's voice", d: icon.voice },
      { href: "/settings", label: es ? "Ajustes del negocio" : "Business settings", d: icon.settings },
      { href: "/account", label: es ? "Mi cuenta" : "My account", d: icon.user },
      { href: "/admin", label: es ? "Admin" : "Admin", d: icon.admin, admin: true },
    ],
  ];

  return (
    <>
      <Suspense fallback={null}><KindWatch onKind={setKind} /></Suspense>
      <header className="topbar">
        <button type="button" className="tb-burger" onClick={() => setDrawer(true)} aria-label={es ? "Menú" : "Menu"} aria-expanded={drawer} data-testid="open-drawer">
          <Icon d={icon.burger} />
        </button>
        <Link href="/" className="tb-brand" aria-label="Loro AI">
          <img src="/brand/loro-icon.svg" alt="" width={32} height={32} />
          <span>Loro AI</span>
        </Link>
        <span className="tb-who" data-testid="tb-who">
          <b className="ellipsis">{title}</b>
          {user.business && title !== user.business && <span className="ellipsis">{user.business}</span>}
        </span>
        {user.business && (
          <span className="tb-org"><span className="tb-label">{es ? "Negocio:" : "Business:"}</span><b>{user.business}</b></span>
        )}
        {DEMO && (
          <span className="tb-demo">
            <b title={es ? "Datos de ejemplo. Nada se envía." : "Sample data. Nothing is sent."}>Demo</b>
            <button type="button" onClick={() => window.dispatchEvent(new Event(TOUR_EVENT))}>{es ? "Recorrido" : "Tour"}</button>
            <button type="button" onClick={resetDemo} disabled={busy} aria-busy={busy || undefined}>{es ? "Reiniciar" : "Reset"}</button>
          </span>
        )}
        <form className="tb-search" method="get" action="/documents" role="search">
          <label className="sr" htmlFor="tb-q">{es ? "Buscar facturas y clientes" : "Search invoices and customers"}</label>
          <input id="tb-q" name="q" type="search" placeholder={es ? "Buscar cliente o número…" : "Search customer or number…"} />
          <button type="submit" aria-label={es ? "Buscar" : "Search"}><Icon d={icon.search} /></button>
        </form>
        <LoroDock lang={lang} />
        <details className="menu" ref={menu}>
          <summary className="avatar" aria-label={t.menu}>{initial}</summary>
          <div className="menu-scrim" aria-hidden="true" onClick={() => { if (menu.current) menu.current.open = false; }} />
          <div className="menu-panel" role="menu">
            <span className="menu-grab" aria-hidden="true" />
            <div className="menu-who">
              <strong className="ellipsis">{user.name || user.email}</strong>
              <span className="muted small ellipsis">{user.email}</span>
            </div>
            <Link role="menuitem" href="/account">{t.myAccount}</Link>
            {user.isAdmin && <Link role="menuitem" href="/admin">{t.adminArea}</Link>}
            <button role="menuitem" onClick={switchLang} disabled={busy} aria-busy={busy || undefined}>{es ? "English" : "Español"}</button>
            <button role="menuitem" onClick={signOut}>{t.signOut}</button>
          </div>
        </details>
      </header>
      {DEMO && <Suspense fallback={null}><DemoTour lang={lang} /></Suspense>}
      {!DEMO && <PushSetup />}
      <nav className="rail" aria-label={es ? "Secciones" : "Sections"}>
        {rail.map((r) => (
          <Link key={r.match} href={r.href} aria-current={here(r.match)} aria-label={r.label} onClick={() => setPending(r.match)} data-tab={r.match}>
            <Icon d={r.d} />
          </Link>
        ))}
      </nav>
      {drawer && (
        <div className="drawer" role="dialog" aria-modal="true" aria-label={es ? "Menú" : "Menu"} data-testid="drawer">
          <div className="drawer-scrim" onClick={() => setDrawer(false)} aria-hidden="true" />
          <aside className="drawer-panel">
            <div className="drawer-head">
              <img src="/brand/loro-icon.svg" alt="" width={30} height={30} />
              <b>Loro AI</b>
              <button type="button" className="tb-burger" onClick={() => setDrawer(false)} aria-label={es ? "Cerrar" : "Close"}><Icon d={icon.close} /></button>
            </div>
            <Link href="/" className="drawer-new"><Icon d={icon.plus} />{es ? "Nueva factura o estimado" : "New invoice or estimate"}</Link>
            {drawerLinks.map((group, i) => (
              <ul key={i} className="drawer-list">
                {group.filter((l) => !l.admin || user.isAdmin).map((l) => (
                  <li key={l.href}><Link href={l.href} aria-current={path === l.href.split("#")[0] && !l.href.includes("#") ? "page" : undefined}><Icon d={l.d} /><span>{l.label}</span></Link></li>
                ))}
              </ul>
            ))}
            <div className="drawer-foot">
              <span className="avatar small" aria-hidden="true">{initial}</span>
              <span className="grow ellipsis">{user.name || user.email}</span>
              <button type="button" className="btn small ghost" onClick={switchLang} disabled={busy}>{es ? "English" : "Español"}</button>
            </div>
          </aside>
        </div>
      )}
    </>
  );
}
