"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { LoroChat } from "@/components/LoroChat";
import type { Lang } from "@/lib/types";

/**
 * Loro on every signed-in page: a round button at the bottom right that opens a side panel with
 * the chat. Pages that show the chat inline (the new project, a project) set data-loro="inline"
 * on <main>, and the button hides there on wide screens so there is one conversation, not two.
 */
export function LoroDock({ lang }: { lang: Lang }) {
  const es = lang === "es";
  const path = usePathname();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setOpen(false);
  }, [path]);
  // On phones the chat takes the whole screen: the tab bar steps aside while it's open.
  useEffect(() => {
    document.documentElement.classList.toggle("loro-open", open);
    return () => document.documentElement.classList.remove("loro-open");
  }, [open]);
  const button = useRef<HTMLButtonElement>(null);

  /** A page that shows the chat inline (new project, a project) has one conversation: go to it instead of opening a second one. */
  function goInline(): boolean {
    const inline = document.querySelector<HTMLElement>('main[data-loro="inline"] .loro-side');
    // Hidden on phones (the chat opens full screen there instead).
    if (!inline || !inline.offsetParent) return false;
    inline.scrollIntoView({ behavior: "smooth", block: "nearest" });
    inline.querySelector<HTMLTextAreaElement>("textarea")?.focus({ preventScroll: true });
    return true;
  }

  useEffect(() => {
    function onOpen() {
      if (!goInline()) setOpen(true);
    }
    window.addEventListener("loro:open", onOpen);
    return () => window.removeEventListener("loro:open", onOpen);
  }, []);
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  function toggle() {
    if (goInline()) return;
    setOpen((o) => !o);
  }

  return (
    <>
      <button ref={button} type="button" className={`tb-loro ${open ? "on" : ""}`} onClick={toggle} aria-expanded={open} aria-controls="loro-panel" data-testid="loro-fab">
        <img src="/brand/loro-icon.svg" alt="" width={26} height={26} />
        <svg className="tb-bubble" viewBox="0 0 24 24" width="21" height="21" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" /><path d="M8.5 12h.01M12 12h.01M15.5 12h.01" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" /></svg>
        <span>{es ? "Habla con Loro" : "Talk to Loro"}</span>
      </button>
      <aside id="loro-panel" role="dialog" aria-modal="false" className={`loro-panel ${open ? "open" : ""}`} aria-label={es ? "Conversación con Loro" : "Conversation with Loro"} aria-hidden={!open} data-testid="loro-panel">
        <div className="loro-panel-head">
          <button type="button" className="lp-back" onClick={() => { setOpen(false); button.current?.focus(); }} aria-label={es ? "Atrás" : "Back"}>
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </button>
          <img src="/brand/loro-icon.svg" alt="" width={26} height={26} />
          <span className="grow lp-title"><strong>Loro</strong><span className="muted small">{es ? "Te ayuda con la app y tus números" : "Helps with the app and your numbers"}</span></span>
          <button type="button" className="btn ghost small lp-x" onClick={() => { setOpen(false); button.current?.focus(); }} aria-label={es ? "Cerrar" : "Close"}>✕</button>
        </div>
        {open && <LoroChat lang={lang} compact autoFocus />}
      </aside>
    </>
  );
}
