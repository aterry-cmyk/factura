import type { Metadata } from "next";
import { AdminNav } from "@/components/AdminNav";
import { HelpDone } from "@/components/HelpDone";
import { Header } from "@/components/Header";
import { listHelpRequests } from "@/lib/business-help";
import { adminPageCtx, headerUser } from "@/lib/session";
import { getSettings } from "@/lib/store";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Piden ayuda" };

const ENTITY: Record<string, [string, string]> = { llc: ["LLC", "LLC"], corp: ["Corporación", "Corporation"], sole: ["A su nombre", "Sole proprietor"], none: ["No registrado", "Not registered"] };

/** Businesses that asked the Loro team for a website or for help with their EIN during setup. */
export default async function HelpRequestsPage() {
  const ctx = await adminPageCtx();
  const [settings, list] = await Promise.all([getSettings(ctx.accountId), listHelpRequests()]);
  const es = settings.lang === "es";
  const open = list.filter((r) => !r.handledAt).length;
  return (
    <main className="wrap wide">
      <Header lang={settings.lang} user={headerUser(ctx)} />
      <h1>{es ? "Admin de Loro AI" : "Loro AI admin"}</h1>
      <AdminNav lang={settings.lang} current="help" />
      <p className="muted">{es ? `${open} por llamar. Website: $300. EIN / registrar el negocio: precio por llamada.` : `${open} to call. Website: $300. EIN / registering the business: price on a call.`}</p>
      {list.length === 0 ? (
        <section className="card"><p className="muted" style={{ margin: 0 }}>{es ? "Nadie ha pedido ayuda todavía." : "Nobody has asked for help yet."}</p></section>
      ) : (
        <section className="card" style={{ padding: 0 }}>
          <div className="tbl-scroll">
            <table className="tbl" data-testid="help-list">
              <thead><tr>
                <th>{es ? "Fecha" : "Date"}</th><th>{es ? "Pide" : "Wants"}</th><th>{es ? "Negocio" : "Business"}</th>
                <th>{es ? "Contacto" : "Contact"}</th><th>{es ? "Registro / EIN" : "Registered / EIN"}</th><th />
              </tr></thead>
              <tbody>
                {list.map((r) => (
                  <tr key={r.id} className={r.handledAt ? "muted" : undefined}>
                    <td>{new Date(r.createdAt).toLocaleDateString(es ? "es-US" : "en-US", { day: "numeric", month: "short" })}</td>
                    <td><strong>{r.wants === "website" ? (es ? "Página web · $300" : "Website · $300") : es ? "Registro / EIN" : "Registration / EIN"}</strong></td>
                    <td>{r.business}<div className="muted small">{r.owner}{r.trade ? ` · ${r.trade}` : ""}{r.state ? ` · ${r.state}` : ""}</div></td>
                    <td>{r.phone && <a href={`tel:${r.phone}`}>{r.phone}</a>}<div className="small">{r.email && <a href={`mailto:${r.email}`}>{r.email}</a>}</div></td>
                    <td>{(ENTITY[r.legalEntity] ?? ["—", "—"])[es ? 0 : 1]} · EIN {r.hasEin == null ? "—" : r.hasEin ? (es ? "sí" : "yes") : "no"}</td>
                    <td><HelpDone id={r.id} done={Boolean(r.handledAt)} es={es} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </main>
  );
}
