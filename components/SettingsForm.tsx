"use client";

import { errorText } from "@/lib/error-text";
import { useState } from "react";
import { dict } from "@/lib/i18n";
import type { Business, Lang } from "@/lib/types";

export function SettingsForm({ lang, hasLogo, business: initial }: { lang: Lang; hasLogo: boolean; business: Business }) {
  const t = dict(lang);
  const [b, setB] = useState({ ...initial, phone: initial.phone.replace(/^\+1/, "") });
  const [msg, setMsg] = useState<{ kind: "" | "bad"; text: string } | null>(null);
  const [logoVersion, setLogoVersion] = useState(hasLogo ? 1 : 0);
  const [busy, setBusy] = useState(false);
  /** Changed since the last save: the Guardar button sticks to the bottom of the screen until saved. */
  const [saved, setSaved] = useState(JSON.stringify({ ...initial, phone: initial.phone.replace(/^\+1/, "") }));
  const dirty = JSON.stringify(b) !== saved;

  async function save() {
    setBusy(true);
    const res = await fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ business: b }),
    }).catch(() => null);
    setBusy(false);
    if (res?.ok) {
      setSaved(JSON.stringify(b));
      return setMsg({ kind: "", text: t.saved });
    }
    const json = res ? ((await res.json().catch(() => ({}))) as { errors?: string[] }) : {};
    setMsg({ kind: "bad", text: json.errors?.map((e) => errorText(e, lang)).join(" ") ?? t.errorGeneric });
  }

  async function upload(file: File) {
    const form = new FormData();
    form.append("logo", file);
    const res = await fetch("/api/settings/logo", { method: "POST", body: form }).catch(() => null);
    if (res?.ok) {
      setLogoVersion((v) => v + 1);
      setMsg({ kind: "", text: t.saved });
    } else {
      const code = res ? ((await res.json().catch(() => ({}))) as { error?: string }).error : "";
      setMsg({
        kind: "bad",
        text: code === "too_big" ? (lang === "es" ? "El logo debe pesar menos de 1 MB." : "The logo must be under 1 MB.")
          : lang === "es" ? "Usa un archivo PNG o JPG." : "Use a PNG or JPG file.",
      });
    }
  }

  async function removeLogo() {
    await fetch("/api/settings/logo", { method: "DELETE" });
    setLogoVersion(0);
  }

  const field = (key: keyof Business, label: string, type = "text") => (
    <div>
      <label htmlFor={`s-${key}`}>{label}</label>
      <input id={`s-${key}`} type={type} value={b[key]} onChange={(e) => setB({ ...b, [key]: e.target.value })} />
    </div>
  );

  return (
    <section className="card stack">
      <h3 style={{ margin: 0 }}>{lang === "es" ? "Tu negocio" : "Your business"}</h3>
      <div>
        <label>{t.logo}</label>
        <div className="row">
          {logoVersion > 0 && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`/api/settings/logo?v=${logoVersion}`} alt="Logo" style={{ maxHeight: 64, maxWidth: 180, background: "#fff", borderRadius: 8, padding: 4 }} />
          )}
          {/* A Loro button in place of the phone's plain "Choose File / No file chosen" box. */}
          <label className="btn small" style={{ cursor: "pointer" }}>
            {logoVersion > 0 ? (lang === "es" ? "Cambiar logo" : "Change logo") : lang === "es" ? "Subir logo" : "Upload logo"}
            <input type="file" accept="image/png,image/jpeg" aria-label={t.logo} onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} className="sr" />
          </label>
          {logoVersion > 0 && <button className="btn small danger" onClick={removeLogo}>{t.removeLogo}</button>}
        </div>
      </div>
      {field("name", t.businessName)}
      {field("ownerName", t.yourName)}
      <div className="grid2">
        {field("phone", t.yourPhone, "tel")}
        {field("email", t.yourEmail, "email")}
      </div>
      {field("address", t.yourAddress)}
      {field("website", "Web")}
      {msg && <p className={`note ${msg.kind}`} role="status">{msg.text}</p>}
      <div className={`save-bar${dirty ? " dirty" : ""}`}>
        <button className="btn secondary" onClick={save} disabled={busy} aria-busy={busy || undefined}>{t.save}</button>
      </div>
    </section>
  );
}
