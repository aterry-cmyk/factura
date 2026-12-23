"use client";

import { useState } from "react";
import type { PayOption } from "@/lib/pay-options";

/** The client's "How to pay": one card per way the business takes money, each with its button. */
export function PayOptions({ options, es, title, online }: { options: PayOption[]; es: boolean; title: string; online: boolean }) {
  const [copied, setCopied] = useState("");
  if (options.length === 0) return null;
  async function copy(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      window.setTimeout(() => setCopied(""), 2000);
    } catch {
      /* the text is on screen to copy by hand */
    }
  }
  return (
    <section className="pay-ways" id="pagar" data-testid="pay-options">
      <h2>{online ? (es ? "O paga de otra forma" : "Or pay another way") : title}</h2>
      <div className="pay-ways-list">
        {options.map((o) => (
          <div key={o.key} className="pay-way" data-testid={`pay-${o.key}`}>
            <strong>{o.title}</strong>
            {o.how && <span className="muted small">{o.how}</span>}
            {o.detail && <span className="pay-detail">{o.detail}</span>}
            {(o.open || o.copy) && (
              <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                {o.open && <a className="btn primary small" href={o.open.url} target="_blank" rel="noopener noreferrer">{o.open.label}</a>}
                {o.copy && o.detail && (
                  <button type="button" className="btn small" onClick={() => copy(o.key, o.detail)}>
                    {copied === o.key ? (es ? "✓ Copiado" : "✓ Copied") : es ? "Copiar" : "Copy"}
                  </button>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
