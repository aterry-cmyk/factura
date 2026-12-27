import type { Lang } from "./types";

// The console's words for what it stores as codes: AI tasks, results, platforms and what people did.
// A code with no entry is shown as it is, so a new one is never hidden.

type Pair = [string, string];
const pick = (map: Record<string, Pair>, code: string, lang: Lang): string => map[code]?.[lang === "es" ? 0 : 1] ?? code;

const TASKS: Record<string, Pair> = {
  parse: ["Escribir el trabajo", "Writing the job"],
  revise: ["Cambiar un borrador", "Changing a draft"],
  voice_turn_reading: ["Entender lo que dijo (voz)", "Reading a spoken turn"],
  whatsapp_reading: ["Entender el mensaje (WhatsApp)", "Reading a WhatsApp message"],
  chat: ["Chat de Loro", "Loro's chat"],
  read_photo: ["Leer una foto", "Reading a photo"],
  read_plans: ["Leer planos", "Reading plans"],
  read_receipt: ["Leer un recibo", "Reading a receipt"],
  price_search: ["Buscar precios", "Price search"],
  costs_parse: ["Anotar gastos", "Logging costs"],
  proposal_build: ["Armar la propuesta", "Building a proposal"],
  proposal_questions: ["Preguntas de la propuesta", "Proposal questions"],
  plan_project: ["Planear un proyecto", "Planning a project"],
  estimator_read: ["Estimador: leer la foto", "Estimator: reading the photo"],
  estimator_products: ["Estimador: productos", "Estimator: products"],
  my_prices_parse: ["Leer su lista de precios", "Reading his price list"],
};
export const taskLabel = (task: string, lang: Lang): string => pick(TASKS, task, lang);

const RESULTS: Record<string, Pair> = {
  ok: ["Bien", "OK"],
  questions: ["Preguntó antes", "Asked first"],
  failed: ["No entendió", "Didn't understand"],
  not_a_job: ["No era un trabajo", "Not a job"],
  cannot: ["No se puede", "Can't be done"],
  unused: ["No hizo falta", "Not needed"],
  error: ["Falló el proveedor", "Provider failed"],
};
export const resultLabel = (result: string, lang: Lang): string => pick(RESULTS, result, lang);

const PLATFORMS: Record<string, Pair> = {
  ios: ["iPhone", "iPhone"],
  android: ["Android", "Android"],
  web: ["Sitio web", "Website"],
  whatsapp: ["WhatsApp", "WhatsApp"],
};
export const platformLabel = (platform: string | null, lang: Lang): string => (platform ? pick(PLATFORMS, platform, lang) : "—");

const ACTIVITY: Record<string, Pair> = {
  signed_up: ["Creó su cuenta", "Signed up"],
  signed_in: ["Entró", "Signed in"],
  setup_done: ["Terminó la configuración", "Finished setup"],
  app_open: ["Abrió la app", "Opened the app"],
  prices_saved: ["Guardó precios", "Saved prices"],
  whatsapp_linked: ["Conectó WhatsApp", "Linked WhatsApp"],
  support_ticket: ["Escribió a soporte", "Wrote to support"],
  voice_turn: ["Habló con Loro", "Talked to Loro"],
  whatsapp_message: ["Le escribió a Loro por WhatsApp", "Messaged Loro on WhatsApp"],
  // A document's own history.
  created: ["Hizo un documento", "Made a document"],
  sent_email: ["Lo envió por correo", "Sent it by email"],
  sent_sms: ["Lo envió por mensaje de texto", "Sent it by text"],
  sent_whatsapp: ["Lo envió por WhatsApp (Loro)", "Sent it on WhatsApp (Loro)"],
  sent_scheduled: ["Se envió a la hora programada", "Went out at the scheduled time"],
  shared_whatsapp: ["Lo envió desde su WhatsApp", "Sent it from his WhatsApp"],
  viewed: ["El cliente lo abrió", "The client opened it"],
  email_opened: ["El cliente abrió el correo", "The client opened the email"],
  accepted_by_customer: ["El cliente lo aceptó", "The client accepted it"],
  paid: ["Lo marcó pagado", "Marked it paid"],
  paid_online: ["El cliente pagó en línea", "The client paid online"],
};

/** "Hizo un documento · F-0003", "Creó su cuenta · teléfono", "Escribió a soporte · S-0012". */
export function activityLabel(kind: string, detail: string, doc: { number: string } | null, lang: Lang): string {
  const base = pick(ACTIVITY, kind, lang);
  const es = lang === "es";
  const how: Record<string, Pair> = { phone: ["teléfono", "phone"], email: ["correo", "email"], apple: ["Apple", "Apple"], voice: ["nota de voz", "voice note"], text: ["texto", "text"], chat: ["plática", "talk"], job: ["un trabajo", "a job"], again: ["no se entendió", "not understood"] };
  const extra = doc ? doc.number : how[detail]?.[es ? 0 : 1] ?? (kind === "support_ticket" || kind === "whatsapp_linked" ? detail : "");
  return extra ? `${base} · ${extra}` : base;
}

/** Seconds with one decimal, from milliseconds: "2.4 s". */
export const seconds = (ms: number | null): string => (ms == null ? "—" : `${(ms / 1000).toFixed(1)} s`);

/** "67%" or a dash when there is nothing to measure yet (never a made-up 0% or 100%). */
export const percent = (v: number | null): string => (v == null ? "—" : `${v}%`);
