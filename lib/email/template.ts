// Loro's email look. Two emails share one shell:
//   clientEmail  — what a contractor's client gets (invoice, estimate, reminder, follow-up). It
//                  speaks for the business: its logo or initials on top, Loro only in the footer.
//   accountEmail — what Loro sends the contractor (welcome, password, support).
// Email-safe on purpose: tables, inline styles, no web fonts, no scripts, images by https address.
// Every word arrives ready from the caller; this file only lays them out and escapes each one.
// Colours are the app's own (app/globals.css) and the invoice sheet's.
import { monogram } from "../document-text";

const C = {
  bg: "#f5f8f3", card: "#ffffff", ink: "#14261d", text: "#1a1f24", muted: "#56685e", line: "#dfe7e0",
  soft: "#f3f5f7", onInk: "#b9c9bf", inkLine: "#3a5145", sun: "#ffb81a", sunSoft: "#fff3d6", warn: "#8a5300",
  accent: "#087a14", accentSoft: "#e6f5e4", bad: "#b3261e", badSoft: "#fdecea",
};
const BODY = `-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif`;
const DISPLAY = `ui-rounded,'SF Pro Rounded','Arial Rounded MT Bold',${BODY}`;

export const esc = (s: string): string =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function shell(p: { lang: string; preheader: string; header: string; card: string; footer: string }): string {
  return `<!doctype html>
<html lang="${esc(p.lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only">
<meta name="supported-color-schemes" content="light only">
<title></title>
<style>
  body { margin:0; padding:0; background:${C.bg}; -webkit-text-size-adjust:100%; }
  a { color:${C.accent}; }
  @media (max-width:480px) {
    .pad { padding-left:20px !important; padding-right:20px !important; }
    .amount { font-size:34px !important; }
    .cta { display:block !important; }
  }
</style>
</head>
<body style="margin:0;padding:0;background:${C.bg}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${C.bg};font-size:1px;line-height:1px">${esc(p.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.bg}" style="background:${C.bg}">
<tr><td align="center" style="padding:28px 12px 36px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px">
    <tr><td class="pad" style="padding:0 8px 16px">${p.header}</td></tr>
    <tr><td bgcolor="${C.card}" style="background:${C.card};border:1px solid ${C.line};border-radius:20px">${p.card}</td></tr>
    <tr><td class="pad" style="padding:20px 8px 0">${p.footer}</td></tr>
  </table>
</td></tr>
</table>
</body>
</html>`;
}

/** The app's main button: sun yellow, ink outline, a thicker ink edge underneath. */
function button(label: string, href: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%"><tr><td align="center">
<a class="cta" href="${esc(href)}" style="display:inline-block;min-width:260px;background:${C.sun};color:${C.ink};font-family:${BODY};font-size:17px;line-height:22px;font-weight:700;text-align:center;text-decoration:none;padding:14px 28px;border:2px solid ${C.ink};border-bottom-width:5px;border-radius:999px">${esc(label)}</a>
</td></tr></table>`;
}

const label = (s: string) =>
  `<div style="font-family:${BODY};font-size:11px;line-height:16px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:${C.muted}">${esc(s)}</div>`;
const rule = `<div style="height:1px;line-height:1px;font-size:1px;background:${C.line}">&nbsp;</div>`;

export type Tone = "sun" | "bad" | "good";
const TAGS: Record<Tone, { bg: string; fg: string }> = {
  sun: { bg: C.sunSoft, fg: C.warn },
  bad: { bg: C.badSoft, fg: C.bad },
  good: { bg: C.accentSoft, fg: C.accent },
};
const tag = (text: string, tone: Tone) =>
  `<span style="display:inline-block;background:${TAGS[tone].bg};color:${TAGS[tone].fg};font-family:${BODY};font-size:11px;line-height:16px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;padding:5px 11px;border-radius:999px">${esc(text)}</span>`;

export interface ClientEmail {
  lang: string;
  /** The line a mail app shows beside the subject. */
  preheader: string;
  business: { name: string; logoUrl?: string; lines: string[] };
  /** A small tag above the greeting: "Vence mañana", "Vencida". */
  status?: { text: string; tone: Tone };
  greeting: string;
  intro: string;
  /** The dark card: what is owed (or the estimate's total) and the document's few facts. */
  card: { label: string; amount: string; rows: [string, string][] };
  /** The work, line by line, and what it adds up to. `more` says how many lines were left for the PDF. */
  detail?: { title: string; items: { name: string; note?: string; amount: string }[]; more?: string; totals: [string, string][] };
  cta: { label: string; href: string };
  /** "El PDF va adjunto a este correo." */
  attached?: string;
  ways?: { title: string; lines: string[] };
  thanks: string;
  /** "¿Preguntas? Responda a este correo…": only when replies really reach the business. */
  reply?: string;
  sentWith: { text: string; href: string; icon: string };
}

/** The email a client gets about an invoice or an estimate. */
export function clientEmail(m: ClientEmail): string {
  const mark = m.business.logoUrl
    ? `<img src="${esc(m.business.logoUrl)}" height="44" alt="${esc(m.business.name)}" style="display:block;height:44px;width:auto;max-width:150px;border:0">`
    : `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="44" height="44" align="center" valign="middle" bgcolor="${C.ink}" style="width:44px;height:44px;background:${C.ink};border-radius:12px;color:#ffffff;font-family:${BODY};font-size:16px;font-weight:700;letter-spacing:.02em">${esc(monogram(m.business.name))}</td></tr></table>`;
  const header = `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
<td valign="middle" style="padding-right:12px">${mark}</td>
<td valign="middle" style="font-family:${BODY};font-size:17px;line-height:22px;font-weight:700;color:${C.ink}">${esc(m.business.name)}</td>
</tr></table>`;

  // A long value (a job address) wraps in its own cell; its label stays on one line, at the top.
  const rows = m.card.rows.map(([k, v]) => `<tr>
<td valign="top" style="padding:5px 16px 5px 0;font-family:${BODY};font-size:14px;line-height:20px;color:${C.onInk};white-space:nowrap">${esc(k)}</td>
<td valign="top" align="right" style="padding:5px 0;font-family:${BODY};font-size:14px;line-height:20px;font-weight:700;color:#ffffff">${esc(v)}</td>
</tr>`).join("");
  const amountCard = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.ink}" style="background:${C.ink};border-radius:16px"><tr><td style="padding:22px 24px 18px">
<div style="font-family:${BODY};font-size:11px;line-height:16px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:${C.onInk}">${esc(m.card.label)}</div>
<div class="amount" style="font-family:${BODY};font-size:40px;line-height:48px;font-weight:800;color:#ffffff;letter-spacing:-.01em;padding:2px 0 14px">${esc(m.card.amount)}</div>
<div style="height:1px;line-height:1px;font-size:1px;background:${C.inkLine}">&nbsp;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:10px">${rows}</table>
</td></tr></table>`;

  const d = m.detail;
  const detail = d?.items.length ? `<tr><td class="pad" style="padding:0 32px 24px">
${rule}
<div style="padding:20px 0 6px">${label(d.title)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
${d.items.map((i) => `<tr>
<td valign="top" style="padding:9px 12px 9px 0;border-bottom:1px solid ${C.line};font-family:${BODY};font-size:15px;line-height:21px;color:${C.text}"><span style="font-weight:700;color:${C.ink}">${esc(i.name)}</span>${i.note ? `<br><span style="font-size:13px;line-height:19px;color:${C.muted}">${esc(i.note)}</span>` : ""}</td>
<td valign="top" align="right" style="padding:9px 0;border-bottom:1px solid ${C.line};font-family:${BODY};font-size:15px;line-height:21px;font-weight:700;color:${C.ink};white-space:nowrap">${esc(i.amount)}</td>
</tr>`).join("")}
${d.more ? `<tr><td colspan="2" style="padding:9px 0;border-bottom:1px solid ${C.line};font-family:${BODY};font-size:13px;line-height:19px;color:${C.muted}">${esc(d.more)}</td></tr>` : ""}
${d.totals.map(([k, v], n) => {
  const last = n === d.totals.length - 1;
  return `<tr>
<td align="right" style="padding:${n === 0 ? 12 : 4}px 12px 0 0;font-family:${BODY};font-size:${last ? 15 : 14}px;line-height:20px;${last ? `font-weight:700;color:${C.ink}` : `color:${C.muted}`}">${esc(k)}</td>
<td align="right" style="padding:${n === 0 ? 12 : 4}px 0 0;font-family:${BODY};font-size:${last ? 15 : 14}px;line-height:20px;${last ? `font-weight:800;color:${C.ink}` : `color:${C.text}`};white-space:nowrap">${esc(v)}</td>
</tr>`;
}).join("")}
</table>
</td></tr>` : "";

  const ways = m.ways?.lines.length ? `<tr><td class="pad" style="padding:0 32px 24px">
${rule}
<div style="padding-top:20px">${label(m.ways.title)}</div>
${m.ways.lines.map((w) => `<div style="font-family:${BODY};font-size:15px;line-height:22px;color:${C.text};padding-top:6px">${esc(w)}</div>`).join("")}
</td></tr>` : "";

  const card = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<tr><td class="pad" style="padding:30px 32px 0">
${m.status ? `<div style="padding-bottom:14px">${tag(m.status.text, m.status.tone)}</div>` : ""}
<div style="font-family:${DISPLAY};font-size:24px;line-height:30px;font-weight:800;color:${C.ink}">${esc(m.greeting)}</div>
<div style="font-family:${BODY};font-size:16px;line-height:24px;color:${C.text};padding:10px 0 22px">${esc(m.intro)}</div>
${amountCard}
</td></tr>
<tr><td class="pad" style="padding:22px 32px 0">${button(m.cta.label, m.cta.href)}</td></tr>
<tr><td class="pad" align="center" style="padding:12px 32px 26px;font-family:${BODY};font-size:13px;line-height:18px;color:${C.muted}">${m.attached ? esc(m.attached) : "&nbsp;"}</td></tr>
${detail}
${ways}
<tr><td class="pad" style="padding:0 32px 30px">
${rule}
<div style="font-family:${BODY};font-size:16px;line-height:22px;font-weight:700;color:${C.accent};padding-top:20px">${esc(m.thanks)}</div>
<div style="font-family:${BODY};font-size:15px;line-height:22px;font-weight:700;color:${C.ink};padding-top:8px">${esc(m.business.name)}</div>
${m.business.lines.map((l) => `<div style="font-family:${BODY};font-size:14px;line-height:20px;color:${C.muted}">${esc(l)}</div>`).join("")}
</td></tr>
</table>`;

  const footer = `${m.reply ? `<div style="font-family:${BODY};font-size:13px;line-height:19px;color:${C.muted};text-align:center">${esc(m.reply)}</div>` : ""}
<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:${m.reply ? 14 : 0}px auto 0"><tr>
<td valign="middle" style="padding-right:8px"><img src="${esc(m.sentWith.icon)}" width="22" height="22" alt="" style="display:block;border-radius:6px;border:0"></td>
<td valign="middle" style="font-family:${BODY};font-size:12px;line-height:18px;color:${C.muted}"><a href="${esc(m.sentWith.href)}" style="color:${C.muted};text-decoration:none">${esc(m.sentWith.text)}</a></td>
</tr></table>`;

  return shell({ lang: m.lang, preheader: m.preheader, header, card, footer });
}

export interface AccountEmail {
  lang: string;
  preheader: string;
  brand: { icon: string; name: string };
  /** The parrot on the welcome email. */
  picture?: { src: string; alt: string };
  title: string;
  lines: string[];
  button?: { label: string; url: string };
  /** Small print under the button. */
  after?: string[];
  footer: { line: string; links: [string, string][] };
}

/** The email Loro sends a contractor about their own account. */
export function accountEmail(m: AccountEmail): string {
  const header = `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
<td valign="middle" style="padding-right:10px"><img src="${esc(m.brand.icon)}" width="40" height="40" alt="" style="display:block;border-radius:11px;border:0"></td>
<td valign="middle" style="font-family:${DISPLAY};font-size:22px;line-height:26px;font-weight:800;color:${C.ink}">${esc(m.brand.name)}</td>
</tr></table>`;

  const card = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
${m.picture ? `<tr><td align="center" bgcolor="${C.sunSoft}" style="background:${C.sunSoft};border-radius:19px 19px 0 0;padding:18px 0 0"><img src="${esc(m.picture.src)}" width="168" height="168" alt="${esc(m.picture.alt)}" style="display:block;border:0"></td></tr>` : ""}
<tr><td class="pad" style="padding:28px 32px 0">
<div style="font-family:${DISPLAY};font-size:24px;line-height:30px;font-weight:800;color:${C.ink}">${esc(m.title)}</div>
${m.lines.map((l) => `<div style="font-family:${BODY};font-size:16px;line-height:24px;color:${C.text};padding-top:12px">${esc(l)}</div>`).join("")}
</td></tr>
${m.button ? `<tr><td class="pad" style="padding:24px 32px 0">${button(m.button.label, m.button.url)}</td></tr>` : ""}
<tr><td class="pad" style="padding:${m.after?.length ? "24px 32px 28px" : "0 32px 30px"}">
${m.after?.length ? `${rule}<div style="padding-top:8px"></div>${m.after.map((l) => `<div style="font-family:${BODY};font-size:13px;line-height:19px;color:${C.muted};padding-top:8px">${esc(l)}</div>`).join("")}` : ""}
</td></tr>
</table>`;

  const footer = `<div style="font-family:${BODY};font-size:13px;line-height:19px;color:${C.muted};text-align:center">${esc(m.footer.line)}</div>
<div style="font-family:${BODY};font-size:12px;line-height:18px;color:${C.muted};text-align:center;padding-top:8px">${m.footer.links.map(([t, u]) => `<a href="${esc(u)}" style="color:${C.muted}">${esc(t)}</a>`).join(" &nbsp;·&nbsp; ")}</div>`;

  return shell({ lang: m.lang, preheader: m.preheader, header, card, footer });
}
