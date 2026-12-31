import { listChangeOrders } from "@/lib/change-orders-store";
import { changeOrderLabel } from "@/lib/change-orders";
import { formatMoney, todayIso } from "@/lib/money";
import { moneySummary, percentDone } from "@/lib/projects";
import { clientProjects, getClient, getProject, listProjects } from "@/lib/projects-store";
import { followUpState, MAX_REMINDERS } from "@/lib/reminders";
import { documentTotals, getDocument, listDocuments } from "@/lib/store";
import type { Doc, Lang, Settings } from "@/lib/types";

// What Loro knows about the page the owner is on: a plain-text sheet of the real records behind it,
// built on the server from the path. Nothing here is written by the model, and nothing a path
// doesn't own (another account's ids) can get in, because every store call checks the account.

export type PageKind = "planner" | "project" | "document" | "client" | "projects" | "documents" | "clients" | "settings" | "home";

export interface PageContext {
  kind: PageKind;
  /** The plain-text facts the model is given, inside <page>. */
  facts: string;
  /** True on the new-project page, where Loro may propose a plan. */
  canPlan: boolean;
  /** Example questions for this page, shown as chips. */
  suggestions: string[];
}

const UUID = /^[0-9a-f-]{36}$/i;
const clean = (s: string) => s.replace(/[<>]/g, "").replace(/\s+/g, " ").trim();

/** Which page a path is, with the record id when it has one. */
export function pageOf(path: string): { kind: PageKind; id: string | null } {
  const p = path.split("?")[0].replace(/\/+$/, "") || "/";
  const seg = p.split("/").filter(Boolean);
  if (seg[0] === "projects" && seg[1] === "new") return { kind: "planner", id: null };
  if (seg[0] === "projects" && seg[1] && UUID.test(seg[1])) return { kind: "project", id: seg[1] };
  if (seg[0] === "projects") return { kind: "projects", id: null };
  if (seg[0] === "documents" && seg[1] && UUID.test(seg[1])) return { kind: "document", id: seg[1] };
  if (seg[0] === "documents") return { kind: "documents", id: null };
  if (seg[0] === "clients" && seg[1] && UUID.test(seg[1])) return { kind: "client", id: seg[1] };
  if (seg[0] === "clients") return { kind: "clients", id: null };
  if (seg[0] === "settings" || seg[0] === "account") return { kind: "settings", id: null };
  return { kind: "home", id: null };
}

export interface PlannerDraft { name: string; description: string; totalCents: number | null; estimateId: string | null }

/** What the "Seguimiento automático" block on the document's page says, as facts for Loro. */
function followUpFacts(doc: Doc): string {
  const f = followUpState(doc, todayIso());
  if (!f.on) return "Automatic follow-ups are OFF for this document (the switch on this page turns them on).";
  const next = f.next ? `next one planned for ${f.next.on} (${f.next.kind.replace("_", " ")})` : "none planned right now";
  return `Automatic follow-ups are ON: Loro checks twice a day and writes to the client itself, at most one message a day per client and ${MAX_REMINDERS} per document; ${next}. The switch on this page turns them off.`;
}

/** Builds the page's facts for an account. `draft` is what the owner has typed on the new-project form so far. */
export async function pageContext(acct: string, settings: Settings, path: string, draft?: PlannerDraft): Promise<PageContext> {
  const lang = settings.lang;
  const es = lang === "es";
  const m = (c: number) => formatMoney(c, lang);
  const { kind, id } = pageOf(path);
  const today = todayIso();
  const head = [`Business: ${clean(settings.name)}${settings.trade ? ` (${clean(settings.trade)})` : ""}`, `Today: ${today}`];

  if (kind === "planner") {
    const est = draft?.estimateId && UUID.test(draft.estimateId) ? await getDocument(acct, draft.estimateId) : null;
    const lines = [
      ...head,
      "Page: New project (the owner is writing the milestone and payment plan).",
      `Project name typed: ${draft?.name ? clean(draft.name) : "(empty)"}`,
      `Description typed: ${draft?.description ? clean(draft.description) : "(empty)"}`,
      `Project total typed: ${draft?.totalCents != null ? m(draft.totalCents) : "(empty)"}`,
    ];
    if (est?.kind === "estimate") {
      lines.push(`From estimate ${est.number} for ${clean(est.customer.name)}: ${m(est.totalCents)}`);
      lines.push("Estimate items:", ...est.items.map((i) => `- ${clean(i.description)}${i.quantity !== 1 ? ` (x${i.quantity})` : ""}`));
    }
    return {
      kind, facts: lines.join("\n"), canPlan: true,
      suggestions: es
        ? ["Proponme el plan de hitos", "Hazlo en 4 hitos con 20% de anticipo", "¿Qué pasos lleva este trabajo?"]
        : ["Propose the milestone plan", "Make it 4 milestones with a 20% deposit", "What steps does this job take?"],
    };
  }

  if (kind === "project" && id) {
    const view = await getProject(acct, id);
    if (!view) return { kind, facts: [...head, "Page: a project that doesn't exist."].join("\n"), canPlan: false, suggestions: [] };
    const { project, milestones, items } = view;
    const [cos, est] = await Promise.all([listChangeOrders(project.id), project.estimateId ? getDocument(acct, project.estimateId) : null]);
    const money = moneySummary(milestones, cos);
    const lines = [
      ...head,
      `Page: project "${clean(project.name)}" (${project.status}) for ${clean(project.customer.name)}${project.customer.phone ? `, phone ${clean(project.customer.phone)}` : ""}${project.customer.email ? `, email ${clean(project.customer.email)}` : ""}.`,
      project.description ? `Description: ${clean(project.description)}` : "",
      project.address ? `Job address (where the work is done): ${clean(project.address)}. "Cambiar" under the project's name changes it.` : `No job address on this project yet ("Agregar la dirección del trabajo" under its name adds one).`,
      est ? `Estimate ${est.number}: ${m(est.totalCents)}, status ${est.status}.` : "No estimate yet (Proposal tab).",
      `Money: contract ${m(money.total)} (initial ${m(money.initial)}, approved changes ${money.changes >= 0 ? "+" : "-"}${m(Math.abs(money.changes))}), received ${m(money.paid)}, invoiced unpaid ${m(money.invoiced)}, not yet invoiced ${m(money.remaining)}.`,
      `Progress: ${percentDone(milestones, items)}% of steps done.${project.startsOn ? ` Starts ${project.startsOn}.` : " No dates on the timeline yet."}`,
      "Milestones:",
      ...milestones.map((ms) => {
        const steps = items.filter((i) => i.milestoneId === ms.id);
        const done = steps.filter((i) => i.doneAt).length;
        return `- ${ms.position + 1}. ${clean(ms.name)}: ${m(ms.amountCents)}, ${ms.status}${ms.invoiceNumber ? ` (invoice ${ms.invoiceNumber})` : ""}, steps ${done}/${steps.length}${ms.startsOn && ms.endsOn ? `, ${ms.startsOn} to ${ms.endsOn}` : ""}`;
      }),
      cos.length ? "Change orders:" : "Change orders: none.",
      ...cos.map((c) => `- ${changeOrderLabel(c)} "${clean(c.title)}": ${c.amountCents >= 0 ? "+" : "-"}${m(Math.abs(c.amountCents))}, ${c.status}${c.decidedByName ? `, signed by ${clean(c.decidedByName)}` : ""}`),
    ].filter(Boolean);
    return {
      kind, facts: lines.join("\n"), canPlan: false,
      suggestions: es
        ? ["¿Cuánto falta por cobrar?", "¿Qué sigue en este proyecto?", "¿Cómo agrego una orden de cambio?"]
        : ["How much is left to collect?", "What's next on this project?", "How do I add a change order?"],
    };
  }

  if (kind === "document" && id) {
    const doc = await getDocument(acct, id);
    if (!doc) return { kind, facts: [...head, "Page: a document that doesn't exist."].join("\n"), canPlan: false, suggestions: [] };
    const lines = [
      ...head,
      `Page: ${doc.kind} ${doc.number} for ${clean(doc.customer.name)}, status ${doc.status}, issued ${doc.issueDate}, due ${doc.dueDate}.`,
      `Total ${m(doc.totalCents)} (subtotal ${m(doc.subtotalCents)}, tax ${m(doc.taxCents)}).${doc.paidAt ? ` Paid ${doc.paidAt.slice(0, 10)}${doc.paidVia === "online" ? ` online${doc.payMethod ? ` by ${doc.payMethod}` : ""}` : ""}.` : ""}${doc.acceptedAt ? ` Accepted ${doc.acceptedAt.slice(0, 10)} by ${clean(doc.acceptedBy)}.` : ""}`,
      doc.sentAt ? `Sent ${doc.sentAt.slice(0, 10)}; messages Loro or the owner sent the client about it since: ${doc.reminderCount}.` : "Not sent yet.",
      doc.jobAddress ? `Job address (where the work is done), printed on it: ${clean(doc.jobAddress)}.` : `No job address on it${doc.status === "draft" || doc.status === "sent" ? ' ("Agregar la dirección del trabajo" on this page opens Editar, where it is typed)' : ""}.`,
      `Client's contact on this document: phone ${doc.customer.phone || "(none)"}, email ${doc.customer.email || "(none)"}. With neither, pressing a send button asks for one.`,
      doc.scheduledSendAt ? `Scheduled to be sent at ${doc.scheduledSendAt} (UTC) by ${doc.scheduledChannel}; "Cambiar" or "Cancelar" on this page.` : "",
      doc.status === "draft" || doc.status === "sent"
        ? `It can still be edited with "Editar" on this page (same number and link; the client sees the new version). "Enviar más tarde" schedules it.`
        : "It can no longer be edited (paid, void or accepted).",
      doc.status === "sent" ? followUpFacts(doc) : "",
      "Lines:",
      ...doc.items.map((i) => `- ${clean(i.description)} x${i.quantity} at ${m(i.unitPriceCents)}`),
      doc.notes ? `Notes: ${clean(doc.notes)}` : "",
    ].filter(Boolean);
    return {
      kind, facts: lines.join("\n"), canPlan: false,
      suggestions: es ? ["¿Ya se envió?", "¿Cómo lo marco pagado?", "¿Qué comisión paga el cliente si paga con tarjeta?"] : ["Was it sent?", "How do I mark it paid?", "What fee does the customer pay by card?"],
    };
  }

  if (kind === "client" && id) {
    const [client, projects] = await Promise.all([getClient(acct, id), clientProjects(acct, id)]);
    if (!client) return { kind, facts: [...head, "Page: a client that doesn't exist."].join("\n"), canPlan: false, suggestions: [] };
    const lines = [
      ...head,
      `Page: client ${clean(client.name)}${client.company ? ` (${clean(client.company)})` : ""}${client.phone ? `, phone ${clean(client.phone)}` : ""}${client.email ? `, email ${clean(client.email)}` : ""}${client.address ? `, address ${clean(client.address)}` : ""}.`,
      client.notes ? `Notes: ${clean(client.notes)}` : "",
      projects.length ? "Projects:" : "Projects: none.",
      ...projects.map((p) => `- ${clean(p.name)} (${p.status}): ${m(p.totalCents)}`),
    ].filter(Boolean);
    return { kind, facts: lines.join("\n"), canPlan: false, suggestions: es ? ["¿Qué proyectos tiene?", "¿Cómo le hago un estimado?"] : ["What projects do they have?", "How do I make them an estimate?"] };
  }

  if (kind === "projects") {
    const projects = await listProjects(acct, 30);
    const lines = [...head, `Page: projects list (${projects.length} shown).`, ...projects.map((p) => `- ${clean(p.name)} for ${clean(p.customer.name)} (${p.status}): ${m(p.totalCents)}, ${percentDone(p.milestones, p.items)}% done`)];
    return { kind, facts: lines.join("\n"), canPlan: false, suggestions: es ? ["¿Qué proyectos están activos?", "¿Cómo creo un proyecto?"] : ["Which projects are active?", "How do I create a project?"] };
  }

  // Home, the documents list, clients and settings: the business's numbers.
  const [totals, docs] = await Promise.all([documentTotals(acct, today), listDocuments(acct, 15)]);
  const lines = [
    ...head,
    `Page: ${kind}.`,
    `Owed on sent invoices: ${m(totals.owed.cents)} (${totals.owed.count}); overdue ${m(totals.overdue.cents)} (${totals.overdue.count}); paid this month ${m(totals.paidThisMonth.cents)} (${totals.paidThisMonth.count}); drafts ${totals.drafts}.`,
    kind === "settings" ? `Payments: Stripe ${settings.stripeReady ? "connected" : "not connected"}; card fee ${settings.cardFeeBps / 100}%, ACH fee ${settings.achFeeBps / 100}% capped at ${m(settings.achFeeCapCents)}; tax ${settings.taxEnabled ? `${settings.taxRate}%` : "off"}; due in ${settings.dueDays} days.` : "",
    docs.length ? "Latest documents:" : "No documents yet.",
    ...docs.map((d) => `- ${d.kind} ${d.number} for ${clean(d.customer.name)}: ${m(d.totalCents)}, ${d.status}, due ${d.dueDate}`),
  ].filter(Boolean);
  return {
    kind, facts: lines.join("\n"), canPlan: false,
    suggestions: es ? ["¿Cuánto me deben?", "¿Qué facturas están vencidas?", "¿Cómo hago una factura por voz?"] : ["How much am I owed?", "Which invoices are overdue?", "How do I make an invoice by voice?"],
  };
}
