"use client";

import { useState } from "react";

/** Marks a help request as called back (or not). */
export function HelpDone({ id, done, es }: { id: string; done: boolean; es: boolean }) {
  const [on, setOn] = useState(done);
  const [busy, setBusy] = useState(false);
  async function flip() {
    setBusy(true);
    const res = await fetch(`/api/admin/help/${id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ done: !on }) }).catch(() => null);
    setBusy(false);
    if (res?.ok) setOn(!on);
  }
  return (
    <button type="button" className={`btn small${on ? " ghost" : ""}`} onClick={flip} disabled={busy} aria-busy={busy || undefined}>
      {on ? (es ? "✓ Atendido" : "✓ Handled") : es ? "Marcar atendido" : "Mark handled"}
    </button>
  );
}
