"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Lang } from "@/lib/types";

type Verdict = "good" | "bad";

/** Under a job in /admin/quality: the admin who read it marks it "bien" or "mal", with a note if he wants. */
export function ReviewButtons({ lang, id, verdict, note }: { lang: Lang; id: string; verdict: Verdict | null; note: string }) {
  const es = lang === "es";
  const router = useRouter();
  const [mine, setMine] = useState<Verdict | null>(verdict);
  const [text, setText] = useState(note);
  const [busy, setBusy] = useState<"" | Verdict | "note">("");
  const [failed, setFailed] = useState(false);

  async function save(next: Verdict | null, what: Verdict | "note") {
    setBusy(what);
    setFailed(false);
    const res = await fetch(`/api/admin/reviews/${id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ verdict: next, note: text }) }).catch(() => null);
    setBusy("");
    if (!res?.ok) return setFailed(true);
    setMine(next);
    router.refresh();
  }

  return (
    <div className="rv-mark" data-testid="review-mark" data-verdict={mine ?? ""}>
      <div className="row">
        {/* Tapping the mark it already has takes it back. */}
        <button type="button" className="chip" aria-pressed={mine === "good"} disabled={busy !== ""} onClick={() => save(mine === "good" ? null : "good", "good")} data-testid="review-good">👍 {es ? "Bien" : "Good"}</button>
        <button type="button" className="chip" aria-pressed={mine === "bad"} disabled={busy !== ""} onClick={() => save(mine === "bad" ? null : "bad", "bad")} data-testid="review-bad">👎 {es ? "Mal" : "Bad"}</button>
        <input className="grow" value={text} onChange={(e) => setText(e.target.value)} maxLength={500} aria-label={es ? "Nota" : "Note"} placeholder={es ? "Nota (opcional): qué estuvo mal" : "Note (optional): what was wrong"} style={{ minWidth: 180 }} />
        {mine && text !== note && <button type="button" className="btn small" disabled={busy !== ""} aria-busy={busy === "note" || undefined} onClick={() => save(mine, "note")}>{es ? "Guardar nota" : "Save note"}</button>}
      </div>
      {failed && <p className="note bad small" role="alert">{es ? "No se pudo guardar." : "It couldn't be saved."}</p>}
    </div>
  );
}
