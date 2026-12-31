"use client";

import { useState } from "react";
import { dict } from "@/lib/i18n";
import type { Lang } from "@/lib/types";
import { MAX_ADDRESS_CHARS, mapsUrl } from "@/lib/validate";

/**
 * Where the project's work is done, under its name: the address with a link to the map, and a small
 * form to add or change it. The milestone invoices made after a change carry the new address.
 */
export function ProjectAddress({ lang, projectId, address }: { lang: Lang; projectId: string; address: string }) {
  const t = dict(lang);
  const es = lang === "es";
  const [saved, setSaved] = useState(address);
  const [text, setText] = useState(address);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFailed(false);
    const res = await fetch(`/api/projects/${projectId}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ address: text }),
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) return setFailed(true);
    const json = (await res.json().catch(() => ({}))) as { address?: string };
    const now = typeof json.address === "string" ? json.address : text.trim();
    setSaved(now);
    setText(now);
    setEditing(false);
  }

  if (!editing)
    return (
      <p className="muted small proj-address" data-testid="project-address">
        {saved ? (
          <>
            <span className="proj-address-label">{t.jobAddress}:</span>{" "}
            <a href={mapsUrl(saved)} target="_blank" rel="noopener noreferrer" title={t.openMap} data-testid="project-address-map">{saved}</a>{" "}
            <button type="button" className="btn small ghost" onClick={() => setEditing(true)} data-testid="project-address-edit">{es ? "Cambiar" : "Change"}</button>
          </>
        ) : (
          <button type="button" className="btn small" onClick={() => setEditing(true)} data-testid="project-address-edit">{t.jobAddressAdd}</button>
        )}
      </p>
    );

  return (
    <form className="proj-address-form" onSubmit={save} data-testid="project-address-form">
      <label className="field">
        <span className="field-label">{t.jobAddress}</span>
        <input value={text} onChange={(e) => setText(e.target.value)} maxLength={MAX_ADDRESS_CHARS} autoComplete="off" autoFocus placeholder={es ? "Calle y número, ciudad, estado" : "Street and number, city, state"} data-testid="project-address-input" />
      </label>
      <p className="muted small" style={{ margin: "4px 0 8px" }}>{es ? "Sale en las facturas de este proyecto que hagas desde ahora." : "It shows on this project's invoices made from now on."}</p>
      <div className="row" style={{ flexWrap: "wrap" }}>
        <button className="btn small" disabled={busy} aria-busy={busy || undefined} data-testid="project-address-save">{es ? "Guardar" : "Save"}</button>
        <button type="button" className="btn small ghost" disabled={busy} onClick={() => { setText(saved); setEditing(false); setFailed(false); }}>{es ? "Cancelar" : "Cancel"}</button>
      </div>
      {failed && <p className="note bad" role="status" style={{ marginTop: 8 }}>{es ? "No se pudo guardar. Intenta de nuevo." : "Couldn't save. Try again."}</p>}
    </form>
  );
}
