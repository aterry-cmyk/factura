"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { PlanMilestone } from "@/lib/projects";
import { aiSetupMessage, blockMessage } from "@/lib/plans";
import type { Lang } from "@/lib/types";

const L = (lang: Lang, es: string, en: string) => (lang === "es" ? es : en);
type Turn = { role: "user" | "assistant"; text: string; plan?: boolean };

/** What the new-project form has typed so far; the planner publishes it so Loro can plan from it. */
export interface LoroDraft { name: string; description: string; totalCents: number | null; estimateId: string | null }
declare global {
  interface WindowEventMap {
    "loro:draft": CustomEvent<LoroDraft>;
    "loro:plan": CustomEvent<PlanMilestone[]>;
    "loro:open": CustomEvent<string | undefined>;
    "loro:draft-request": CustomEvent<void>;
  }
}

/**
 * Talking to Loro about the page you're on. The browser keeps the conversation (per page, for the
 * session); the server reads the page's real records by path, and nothing is saved by a reply.
 * On the new-project page a plan Loro proposes is handed to the form through a window event.
 */
export function LoroChat({ lang, compact = false, autoFocus = false }: { lang: Lang; compact?: boolean; autoFocus?: boolean }) {
  const path = usePathname() ?? "/";
  const key = `loro:${path}`;
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [meta, setMeta] = useState<{ suggestions: string[]; canPlan: boolean; ready: boolean } | null>(null);
  const draft = useRef<LoroDraft | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(key);
      setTurns(saved ? (JSON.parse(saved) as Turn[]) : []);
    } catch {
      setTurns([]);
    }
    setError("");
    let on = true;
    fetch(`/api/loro?path=${encodeURIComponent(path)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { suggestions?: string[]; canPlan?: boolean; ready?: boolean } | null) => {
        if (!on) return;
        if (j) setMeta({ suggestions: j.suggestions ?? [], canPlan: Boolean(j.canPlan), ready: j.ready !== false });
        else setMeta((m) => ({ suggestions: m?.suggestions ?? [], canPlan: Boolean(m?.canPlan), ready: false }));
      })
      .catch(() => { if (on) setMeta((m) => ({ suggestions: m?.suggestions ?? [], canPlan: Boolean(m?.canPlan), ready: false })); });
    return () => {
      on = false;
    };
  }, [key, path]);
  useEffect(() => {
    function onDraft(e: CustomEvent<LoroDraft>) {
      draft.current = e.detail;
    }
    window.addEventListener("loro:draft", onDraft);
    return () => window.removeEventListener("loro:draft", onDraft);
  }, []);
  useEffect(() => {
    const el = end.current?.parentElement;
    if (el) el.scrollTop = el.scrollHeight;
  }, [turns, busy]);
  useEffect(() => {
    if (autoFocus) box.current?.focus();
  }, [autoFocus]);

  function remember(next: Turn[]) {
    setTurns(next);
    try {
      sessionStorage.setItem(key, JSON.stringify(next.slice(-40)));
    } catch {}
  }

  async function send(message?: string) {
    const q = (message ?? text).trim();
    if (!q || busy) return;
    setText("");
    setError("");
    const asked: Turn[] = [...turns, { role: "user", text: q }];
    remember(asked);
    setBusy(true);
    window.dispatchEvent(new CustomEvent("loro:draft-request"));
    const res = await fetch("/api/loro", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path, messages: asked.slice(-20).map((t) => ({ role: t.role, text: t.text })), draft: draft.current }),
    }).catch(() => null);
    const json = res ? ((await res.json().catch(() => ({}))) as { reply?: string; plan?: PlanMilestone[] | null; error?: string }) : {};
    setBusy(false);
    if (res?.ok && json.reply) {
      if (json.plan) window.dispatchEvent(new CustomEvent("loro:plan", { detail: json.plan }));
      remember([...asked, { role: "assistant", text: json.reply, plan: Boolean(json.plan) }]);
      return;
    }
    remember(turns);
    setText(q);
    const code = json.error;
    setError(
      res?.status === 402 ? (blockMessage(code, lang) ?? "")
      : aiSetupMessage(code, lang)
      ?? (code === "bad_messages" ? L(lang, "Escribe tu pregunta primero.", "Type your question first.") : L(lang, "Loro no pudo responder. Intenta de nuevo.", "Loro couldn't answer. Try again.")),
    );
  }

  function clear() {
    remember([]);
    setError("");
  }

  const disabled = busy || meta?.ready === false;
  return (
    <div className={`loro ${compact ? "compact" : ""}`} data-testid="loro-chat">
      <div className="loro-thread" aria-live="polite">
        {turns.length === 0 && !busy && (
          <div className="loro-hello">
            <p className="loro-msg bot">
              {meta?.canPlan
                ? L(lang, "Cuéntame del trabajo y te propongo el plan de hitos y pagos. También puedes preguntarme lo que quieras de esta página.", "Tell me about the job and I'll propose the milestone and payment plan. You can also ask me anything about this page.")
                : L(lang, "Pregúntame lo que quieras de lo que ves aquí: cuánto falta por cobrar, qué sigue, dónde está algo en la app.", "Ask me anything about what you see here: what's left to collect, what's next, where something is in the app.")}
            </p>
            {meta?.suggestions.length ? (
              <div className="chips" data-testid="loro-suggestions">
                {meta.suggestions.map((s) => (
                  <button key={s} type="button" className="chip" onClick={() => send(s)} disabled={disabled}>{s}</button>
                ))}
              </div>
            ) : null}
          </div>
        )}
        {turns.map((t, i) => (
          <p key={i} className={`loro-msg ${t.role === "user" ? "me" : "bot"}`} data-testid={t.role === "user" ? "loro-user" : "loro-reply"}>
            {t.text}
            {t.plan && <span className="badge" style={{ marginLeft: 8 }}>{L(lang, "Plan en el formulario", "Plan in the form")}</span>}
          </p>
        ))}
        {busy && (
          <p className="loro-msg bot thinking" data-testid="loro-thinking">
            <span className="loro-dots"><i /><i /><i /></span> {L(lang, "Loro está pensando…", "Loro is thinking…")}
          </p>
        )}
        <div ref={end} />
      </div>
      {meta?.ready === false && <p className="note warn small">{aiSetupMessage("ai_setup", lang)}</p>}
      {error && <p className="note bad small" role="alert">{error}</p>}
      <form
        className="loro-form"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <label className="sr" htmlFor={`loro-box-${compact ? "c" : "i"}`}>{L(lang, "Escríbele a Loro", "Write to Loro")}</label>
        <textarea
          id={`loro-box-${compact ? "c" : "i"}`}
          ref={box}
          rows={1}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void send();
            }
          }}
          placeholder={meta?.canPlan ? L(lang, "Ej.: 4 hitos, 20% de anticipo", "E.g.: 4 milestones, 20% deposit") : L(lang, "Pregúntale a Loro…", "Ask Loro…")}
          maxLength={2000}
          disabled={meta?.ready === false}
          data-testid="loro-input"
        />
        <button type="submit" className="loro-sendbtn" disabled={disabled || !text.trim()} data-testid="loro-send" aria-label={L(lang, "Enviar", "Send")}>
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
        {turns.length > 0 && <button type="button" className="btn ghost small" onClick={clear} disabled={busy} aria-busy={busy || undefined}>{L(lang, "Borrar", "Clear")}</button>}
      </form>
    </div>
  );
}
