import { after } from "next/server";
import { speechConfigured, voiceSpec } from "@/lib/speech";
import { sayLink, spoken } from "@/lib/whatsapp/voice";
import { recordUsage } from "@/lib/accounts";
import { appBase } from "@/lib/deliver";
import { sql } from "@/lib/db";
import { catalog, getSettings } from "@/lib/store";
import { MAX_AUDIO_BYTES, audioExtension, transcribe, voiceNotesConfigured, vocabularyHint } from "@/lib/transcribe";
import { forwardClientReply } from "@/lib/whatsapp/clients";
import { noteActivity } from "@/lib/activity";
import { handleMessage } from "@/lib/whatsapp/flow";
import { codeIn, finishLink, linkForPhone, noteCodeTry, tooManyCodeTries, type WaLink } from "@/lib/whatsapp/links";
import { notLinked } from "@/lib/whatsapp/text";
import { fetchMedia, isCarrierKeyword, readInbound, sendTelnyxSms, sendWhatsApp, telnyxConfigured, textingConfigured, verifyTelnyx, type Inbound } from "@/lib/whatsapp/telnyx";

// Telnyx calls this for every message to Loro's number: WhatsApp, and plain text messages (SMS/MMS).
// It answers at once (Telnyx waits a few seconds and retries once) and does the work after:
// transcribing, reading and replying the same way he wrote.
export const maxDuration = 120;

export async function POST(req: Request) {
  if (!telnyxConfigured()) return new Response("Telnyx isn't set up", { status: 501 });
  const raw = await req.text();
  if (!verifyTelnyx(raw, req.headers.get("telnyx-signature-ed25519"), req.headers.get("telnyx-timestamp"), process.env.TELNYX_PUBLIC_KEY))
    return new Response("Forbidden", { status: 403 });
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return new Response("Bad request", { status: 400 });
  }
  shortCodeNote(json);
  const msg = readInbound(json);
  // Delivery receipts and anything that isn't a message to Loro: nothing to do.
  if (!msg) return Response.json({ ok: true });
  // STOP, START, HELP by text: the carriers' own words, answered by Telnyx. Loro says nothing more.
  if (msg.channel === "sms" && (!textingConfigured() || isCarrierKeyword(msg.text))) return Response.json({ ok: true });
  // Telnyx retries what it thinks failed: each message is handled once.
  const [fresh] = await sql()`insert into whatsapp_inbound (sid) values (${msg.eventId}) on conflict do nothing returning sid`;
  if (!fresh) return Response.json({ ok: true });
  const base = appBase(req.url);
  after(() => work(msg, base).catch((err) => console.error("[whatsapp]", err)));
  return Response.json({ ok: true });
}

async function work(msg: Inbound, base: string): Promise<void> {
  const phone = msg.from;
  const reply = (body: string, mediaUrl?: string, fileName = "Loro.pdf") =>
    (msg.channel === "sms"
      ? // A text can't carry a PDF: the link to it goes in the message.
        sendTelnyxSms(phone, mediaUrl ? `${body}\n\n${mediaUrl}` : body)
      : sendWhatsApp(phone, { body, document: mediaUrl ? { url: mediaUrl, filename: fileName } : undefined })
    ).then((r) => {
      if (!r.ok) console.error(`[${msg.channel} reply]`, r.detail);
    });
  const text = msg.text;

  // Linking: he sent the code the app showed him.
  const code = codeIn(text);
  if (code) {
    if (await tooManyCodeTries(phone)) return;
    const done = await finishLink(phone, code);
    if (!done.ok) {
      await noteCodeTry(phone);
      return reply(done.reason === "taken"
        ? "Este número ya está conectado a otra persona en Loro. Desconéctalo allá primero.\n\nThis number is already connected to someone else in Loro. Unlink it there first."
        : "Ese código no sirve o ya venció. Pide uno nuevo en la app (Ajustes → WhatsApp).\n\nThat code is wrong or expired. Get a new one in the app (Settings → WhatsApp).");
    }
    if (msg.channel === "whatsapp") await sql()`update whatsapp_links set last_inbound_at = now() where user_id = ${done.link.userId}`;
    await noteActivity({ accountId: done.link.accountId, userId: done.link.userId, kind: "whatsapp_linked", platform: "whatsapp", detail: msg.channel });
    const s = await getSettings(done.link.accountId);
    return reply(s.lang === "es"
      ? `✅ Listo${done.link.name ? `, ${done.link.name.split(" ")[0]}` : ""}. Este WhatsApp ya está conectado a ${s.name || "tu cuenta"}.\n\nMándame una nota de voz o escríbeme, por ejemplo: "Factura para Juan Pérez, pintura exterior, 1,200". Te muestro el borrador y nada se envía hasta que digas *Enviar*.`
      : `✅ Done${done.link.name ? `, ${done.link.name.split(" ")[0]}` : ""}. This WhatsApp is now connected to ${s.name || "your account"}.\n\nSend me a voice note or a message, for example: "Invoice for John Smith, exterior painting, 1,200". I'll show you the draft and nothing is sent until you say *Send*.`);
  }

  const link = await linkForPhone(phone);
  if (!link) {
    const client = await forwardClientReply(phone, text || "(nota de voz o archivo)");
    if (client) return reply(`Gracias, le pasamos su mensaje a ${client.business}.\n\nThanks, we passed your message to ${client.business}.`);
    // One answer a day to an unknown number, so nobody can use Loro to spam it.
    const [seen] = await sql()`select 1 from auth_attempts where key = ${`wa-unknown:${phone}`} and created_at > now() - interval '1 day'`;
    if (seen) return;
    await sql()`insert into auth_attempts (key) values (${`wa-unknown:${phone}`})`;
    return reply(notLinked());
  }

  // He wrote on WhatsApp: for the next 24 hours Loro may also tell him when a client opens or pays.
  if (msg.channel === "whatsapp") await sql()`update whatsapp_links set last_inbound_at = now() where user_id = ${link.userId}`;
  const heard = await heardFrom(link, msg, reply);
  if (heard === undefined) return;
  const replies = await handleMessage(link, heard, { base, voice: isVoiceNote(msg) });
  // He talked to Loro: Loro talks back (a voice note in Loro's voice), after the written answer and
  // the PDF, which keep every number and link.
  const talkBack = msg.channel === "whatsapp" && isVoiceNote(msg) && speechConfigured();
  const s = talkBack ? await getSettings(link.accountId) : null;
  for (const r of replies) {
    await reply(r.body, r.mediaUrl, r.fileName);
    if (!s) continue;
    const words = r.say ?? spoken(r.body, s.lang);
    if (!words) continue;
    const spec = voiceSpec(s);
    if (!spec) continue;
    const sent = await sendWhatsApp(phone, { audio: sayLink(base, { text: words, spec }) });
    if (!sent.ok) console.error("[whatsapp voice reply]", sent.detail);
  }
}

const isVoiceNote = (msg: Inbound): boolean =>
  Boolean(msg.media && (msg.media.kind === "audio" || msg.media.kind === "voice" || msg.media.mimeType.startsWith("audio/")));

/** His words: the typed text, or the voice note transcribed (echoed back so he can check it). undefined = already answered. */
async function heardFrom(link: WaLink, msg: Inbound, reply: (b: string) => Promise<void>): Promise<string | null | undefined> {
  const text = msg.text;
  const type = msg.media?.mimeType || (msg.media?.kind === "audio" || msg.media?.kind === "voice" ? "audio/ogg" : "");
  if (msg.media && (msg.media.kind === "audio" || msg.media.kind === "voice" || type.startsWith("audio/"))) {
    const s = await getSettings(link.accountId);
    if (!voiceNotesConfigured() || !audioExtension(type)) {
      await reply(s.lang === "es" ? "Todavía no puedo escuchar notas de voz aquí. Escríbemelo, por favor." : "I can't listen to voice notes here yet. Please type it.");
      return undefined;
    }
    const media = await fetchMedia(msg.media, MAX_AUDIO_BYTES);
    if (!media.ok) {
      console.error("[whatsapp media]", media.detail);
      await reply(s.lang === "es" ? "No pude abrir esa nota de voz. Mándala otra vez." : "I couldn't open that voice note. Please send it again.");
      return undefined;
    }
    const words = (await catalog(link.accountId, 30)).map((c) => c.description);
    const out = await transcribe(media.bytes, media.type || type, { lang: s.lang, hint: vocabularyHint(words, s.lang) });
    if (!out.ok) {
      if (out.reason !== "empty") console.error("[whatsapp transcribe]", out.detail);
      await reply(s.lang === "es" ? "No te entendí en la nota de voz. Inténtalo otra vez, o escríbemelo." : "I couldn't make out the voice note. Try again, or type it.");
      return undefined;
    }
    await recordUsage(link.accountId, "transcribe_seconds", out.seconds);
    await reply(`🎙️ ${s.lang === "es" ? "Escuché" : "I heard"}: "${out.text}"`);
    return text ? `${text}\n${out.text}` : out.text;
  }
  if (msg.media && !text) return null;
  return text;
}

/**
 * A text from a short code (a 3–6 digit sender: Meta's WhatsApp sign-up code, a bank, a carrier) is
 * never a contractor, so Loro doesn't answer it; it's written to the server log so the team can read
 * a verification code sent to Loro's own number.
 */
function shortCodeNote(json: unknown): void {
  const data = (json as { data?: { event_type?: string; payload?: { type?: string; from?: { phone_number?: string }; text?: string } } })?.data;
  const p = data?.payload;
  if (data?.event_type !== "message.received" || !/^(sms|mms)$/i.test(p?.type ?? "")) return;
  const from = String(p?.from?.phone_number ?? "");
  if (/^\+?\d{3,6}$/.test(from)) console.log("[sms from short code]", from, String(p?.text ?? "").slice(0, 300));
}
