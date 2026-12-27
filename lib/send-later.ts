// "Enviar más tarde": the limits on when, and how the time is said. No database here.
import type { Lang, SendChannel } from "./types";

/** At least this far ahead, so the job (every 15 minutes) can't have passed it already. */
export const MIN_AHEAD_MS = 5 * 60_000;
/** Clocks differ a little between a phone and the server. */
const CLOCK_SLACK_MS = 60_000;
export const MAX_AHEAD_DAYS = 60;

/** Why this time can't be used, or null when it can. */
export function scheduleProblem(at: Date, now: Date): "bad_time" | null {
  const ms = at.getTime();
  if (!Number.isFinite(ms)) return "bad_time";
  const ahead = ms - now.getTime();
  if (ahead < MIN_AHEAD_MS - CLOCK_SLACK_MS) return "bad_time";
  if (ahead > MAX_AHEAD_DAYS * 86_400_000) return "bad_time";
  return null;
}

/** The first quarter-hour that is far enough ahead: what the picker starts on. */
export function firstSlot(now: Date): Date {
  const step = 15 * 60_000;
  return new Date(Math.ceil((now.getTime() + MIN_AHEAD_MS) / step) * step);
}

const VIA: Record<SendChannel, [string, string]> = {
  email: ["por correo", "by email"],
  sms: ["por texto", "by text"],
  whatsapp: ["por WhatsApp", "on WhatsApp"],
};

export const channelWords = (channel: SendChannel, lang: Lang): string => VIA[channel][lang === "es" ? 0 : 1];

const sameDay = (a: Date, b: Date): boolean => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/**
 * "mañana a las 8:00 a. m., por texto" — in the reader's own time zone (this runs in the browser).
 * Today and tomorrow are said in words; any other day by its date.
 */
export function scheduleWords(at: Date, channel: SendChannel, lang: Lang, now = new Date()): string {
  const es = lang === "es";
  const locale = es ? "es-US" : "en-US";
  const time = at.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const day = sameDay(at, now)
    ? es ? "hoy" : "today"
    : sameDay(at, tomorrow)
      ? es ? "mañana" : "tomorrow"
      : es ? `el ${at.toLocaleDateString(locale, { day: "numeric", month: "long" })}` : at.toLocaleDateString(locale, { month: "long", day: "numeric" });
  return es ? `${day} a las ${time}, ${channelWords(channel, lang)}` : `${day} at ${time}, ${channelWords(channel, lang)}`;
}
