"use client";

import { useState } from "react";
import { OneTimeLink } from "./AdminTools";
import type { Team } from "@/lib/team";
import type { Lang } from "@/lib/types";

// The owner's team: who signs in to this business, pending invites, and inviting someone new. An
// invite joins this account; it never creates another business.

const L = (lang: Lang, es: string, en: string) => (lang === "es" ? es : en);

export function TeamSettings({ lang, initial, planName, upgradeNote }: { lang: Lang; initial: Team; planName: string; upgradeNote: boolean }) {
  const [team, setTeam] = useState(initial);
  const [email, setEmail] = useState("");
  const [link, setLink] = useState<{ link: string; email: string; days: number } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const full = team.seats !== null && team.used >= team.seats;
  const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(lang === "es" ? "es-US" : "en-US", { day: "numeric", month: "short" }) : L(lang, "todavía no", "not yet"));

  async function reload() {
    const r = await fetch("/api/team");
    if (r.ok) setTeam((await r.json()) as Team);
  }

  async function invite(e: React.FormEvent) {
    e.preventDefault();
    setBusy("invite");
    setError("");
    const r = await fetch("/api/team", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email }) }).catch(() => null);
    setBusy(null);
    if (r?.ok) {
      setLink((await r.json()) as { link: string; email: string; days: number });
      setEmail("");
      await reload();
      return;
    }
    const code = r ? ((await r.json().catch(() => ({}))) as { error?: string }).error : "";
    setError(
      code === "email_taken" ? L(lang, "Ese email ya tiene su propia cuenta de Loro. Usa otro email para tu equipo.", "That email already has its own Loro account. Use another email for your team.")
      : code === "no_seats" ? L(lang, "Ya usaste todos los accesos de tu plan.", "You've used every login your plan includes.")
      : code === "already_invited" ? L(lang, "Ya invitaste ese email. Cancela la invitación si quieres una nueva.", "You already invited that email. Cancel that invite to make a new one.")
      : code === "invalid_email" ? L(lang, "Revisa el email.", "Check the email.")
      : L(lang, "No se pudo crear la invitación. Inténtalo otra vez.", "The invite couldn't be made. Please try again."));
  }

  async function remove(kind: "members" | "invites", id: string, who: string) {
    const ask = kind === "members"
      ? L(lang, `¿Quitar a ${who} del equipo? Ya no podrá entrar.`, `Remove ${who} from the team? They won't be able to sign in.`)
      : L(lang, `¿Cancelar la invitación de ${who}?`, `Cancel the invite for ${who}?`);
    if (!window.confirm(ask)) return;
    setBusy(id);
    await fetch(`/api/team/${kind}/${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => null);
    setBusy(null);
    await reload();
  }

  return (
    <div className="stack">
      <section className="card stack" data-testid="team">
        <div className="row">
          <h2 className="grow" style={{ margin: 0 }}>{L(lang, "Tu equipo", "Your team")}</h2>
          <span className="badge" data-testid="seats">
            {team.seats === null ? L(lang, `${team.used} accesos`, `${team.used} logins`) : `${team.used} / ${team.seats} ${L(lang, "accesos", "logins")}`} · {planName}
          </span>
        </div>
        <div className="tbl-scroll"><table className="tbl">
          <thead><tr><th>{L(lang, "Persona", "Person")}</th><th>{L(lang, "Rol", "Role")}</th><th>{L(lang, "Última vez", "Last in")}</th><th></th></tr></thead>
          <tbody>
            {team.members.map((m) => (
              <tr key={m.userId} data-member={m.email}>
                <td><b>{m.name || m.email}</b><div className="muted small">{m.email}</div></td>
                <td>{m.role === "owner" ? L(lang, "Dueño", "Owner") : L(lang, "Equipo", "Team")}</td>
                <td className="nowrap">{date(m.lastLoginAt)}</td>
                <td style={{ textAlign: "right" }}>
                  {m.role === "member" && (
                    <button className="btn small" onClick={() => remove("members", m.userId, m.name || m.email)} disabled={busy !== null} aria-busy={busy === m.userId || undefined}>{L(lang, "Quitar", "Remove")}</button>
                  )}
                </td>
              </tr>
            ))}
            {team.invites.map((i) => (
              <tr key={i.id} data-invite={i.email}>
                <td><b>{i.email}</b><div className="muted small">{L(lang, "Invitación enviada; vence el", "Invite sent; expires")} {date(i.expiresAt)}</div></td>
                <td><span className="badge warn">{L(lang, "Pendiente", "Pending")}</span></td>
                <td>—</td>
                <td style={{ textAlign: "right" }}>
                  <button className="btn small" onClick={() => remove("invites", i.id, i.email)} disabled={busy !== null} aria-busy={busy === i.id || undefined}>{L(lang, "Cancelar", "Cancel")}</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table></div>
      </section>

      <section className="card stack">
        <h2 style={{ margin: 0 }}>{L(lang, "Invitar a alguien", "Invite someone")}</h2>
        <p className="muted small" style={{ margin: 0 }}>
          {L(lang, "Tu gente de la oficina o de la cuadrilla entra a esta misma cuenta: ve tus clientes, facturas y proyectos. Los ajustes del negocio, los pagos y el equipo siguen siendo solo tuyos.",
            "Your office or crew joins this same account: they see your clients, invoices and projects. The business settings, payments and the team stay yours only.")}
        </p>
        {link ? (
          <>
            <OneTimeLink lang={lang} link={link.link} note={L(lang, `Mándalo por WhatsApp o texto. Sirve para ${link.email}, una vez, durante ${link.days} días.`, `Send it by WhatsApp or text. It works for ${link.email}, once, for ${link.days} days.`)} />
            <button className="btn small" style={{ alignSelf: "flex-start" }} onClick={() => setLink(null)}>{L(lang, "Invitar a otra persona", "Invite someone else")}</button>
          </>
        ) : full ? (
          <p className="note warn" data-testid="team-full">
            {upgradeNote
              ? L(lang, "Loro Invoicing es para una persona. Los accesos para tu equipo vienen con Loro CRM: escríbenos para cambiar de plan.", "Loro Invoicing is for one person. Logins for your team come with Loro CRM: write to us to change your plan.")
              : L(lang, "Ya usaste todos los accesos de tu plan. Quita a alguien o cancela una invitación para invitar a otra persona.", "You've used every login your plan includes. Remove someone or cancel an invite to invite someone else.")}
          </p>
        ) : (
          <form onSubmit={invite} className="row" noValidate>
            <label className="sr" htmlFor="team-email">Email</label>
            <input id="team-email" type="email" className="grow" placeholder={L(lang, "email de tu ayudante", "your helper's email")} value={email} onChange={(e) => setEmail(e.target.value)} style={{ minWidth: 200 }} />
            <button className="btn primary" disabled={busy !== null || !email} aria-busy={busy === "invite" || undefined}>{L(lang, "Crear invitación", "Create invitation")}</button>
          </form>
        )}
        {error && <p className="note bad small" role="alert">{error}</p>}
      </section>
    </div>
  );
}
