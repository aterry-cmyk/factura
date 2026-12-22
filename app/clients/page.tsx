import Link from "next/link";
import { Header } from "@/components/Header";
import { formatMoney } from "@/lib/money";
import { listClients } from "@/lib/projects-store";
import { headerUser, pageCtx } from "@/lib/session";
import { getSettings } from "@/lib/store";

export const dynamic = "force-dynamic";

/** Every client, with their projects, documents, what they owe and what they've paid. */
export default async function ClientsPage() {
  const ctx = await pageCtx();
  const [settings, clients] = await Promise.all([getSettings(ctx.accountId), listClients(ctx.accountId)]);
  const lang = settings.lang;
  const es = lang === "es";
  const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";
  /** +13015550122 → (301) 555-0122; anything else as it was typed. */
  const prettyPhone = (p: string) => {
    const m = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(p ?? "");
    return m ? `(${m[1]}) ${m[2]}-${m[3]}` : p;
  };
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const counts = (projects: number, docs: number) =>
    [projects ? plural(projects, es ? "proyecto" : "project", es ? "proyectos" : "projects") : "", docs ? plural(docs, es ? "factura o estimado" : "invoice or estimate", es ? "facturas y estimados" : "invoices and estimates") : ""].filter(Boolean).join(" · ");
  return (
    <main className="wrap mid">
      <Header lang={lang} user={headerUser(ctx)} />
      <div className="row" style={{ marginBottom: 12 }}>
        <h1 className="grow" style={{ margin: 0 }}>{es ? "Clientes" : "Clients"}</h1>
        <Link className="btn" href="/?talk=1">{es ? "Nueva factura" : "New invoice"}</Link>
      </div>
      {clients.length === 0 ? (
        <section className="card"><p style={{ margin: 0 }}>{es ? "Los clientes aparecen aquí en cuanto haces una factura, un estimado o un proyecto para alguien." : "Clients appear here as soon as you make an invoice, an estimate or a project for someone."}</p></section>
      ) : (
        <ul className="rows" data-testid="client-list">
          {clients.map((c) => (
            <li key={c.id}>
              <Link href={`/clients/${c.id}`}>
                <span className="av" aria-hidden="true">{initials(c.name)}</span>
                <span className="grow">
                  <b>{c.name}{c.company ? <span className="muted"> · {c.company}</span> : null}</b>
                  <span>{[prettyPhone(c.phone), counts(c.projects, c.documents)].filter(Boolean).join(" · ")}</span>
                </span>
                <span className="r">
                  {c.owedCents > 0 ? (
                    <><b className="amount">{formatMoney(c.owedCents, lang).replace(/\.00$/, "")}</b><span className="pill due">{es ? "Debe" : "Owes"}</span></>
                  ) : (
                    <><b className="amount">{formatMoney(c.paidCents, lang).replace(/\.00$/, "")}</b><span className="pill paid">{es ? "Pagado" : "Paid"}</span></>
                  )}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
