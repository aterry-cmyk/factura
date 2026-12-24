import type { Lang } from "./types";

// How Loro words what he says out loud. The facts never change here (amounts, names, the items):
// only his openers, so he sounds like a friend from the owner's own country instead of reading the
// same stiff line every time. The same table lives in the iPhone app (native/Sources/LoroVoice/Persona.swift).

/** What friends call each other there. Only used when Loro speaks with that country's accent. */
const FRIEND: Record<string, string> = {
  MX: "compa", PR: "mi pana", DO: "manito", CU: "asere", GT: "mano", SV: "maje", HN: "maje", NI: "maje",
  CO: "parce", VE: "mi pana", EC: "pana", PE: "causa", AR: "che",
};

/** The first thing he says when he has the job, where a country has its own way of saying "on it". */
const ON_IT: Record<string, string> = {
  MX: "Órale, compa, ya te la armo.", PE: "Ya, causa, ahorita te la armo.", CO: "De una, parce, ya te la armo.",
  AR: "Dale, che, ya te la armo.", CU: "Dale, asere, ya te la armo.", DO: "Tranquilo, manito, ya te la armo.",
};

export interface Tone {
  lang: Lang;
  /** The owner's country code ("PE"). */
  country: string;
  /** True when Loro speaks the way people do in that country (see `speaksLocal` in lib/voice.ts). */
  local: boolean;
}

/** What friends call each other in his country, or "" when Loro keeps it neutral. */
export const friend = (t: Tone): string => (t.lang === "es" && t.local ? FRIEND[t.country] ?? "" : "");

/** The ways he can say each thing; one is picked each time so he doesn't repeat himself. */
export function lines(t: Tone): { ack: string[]; ready: string[]; go: string[] } {
  if (t.lang === "en")
    return { ack: ["Got it, putting it together.", "On it, give me a second.", "You got it, one moment."], ready: ["Done!", "All set.", "Here you go."], go: ["Okay.", "Got it."] };
  const f = friend(t);
  if (!f)
    return { ack: ["Dale, ya te la armo.", "Listo, dame un segundito.", "Va, ahorita te la tengo."], ready: ["¡Listo!", "Ya quedó.", "Aquí está."], go: ["Va.", "Bien."] };
  const own = ON_IT[t.country];
  return {
    ack: [own ?? `Dale, ${f}, ya te la armo.`, `Listo, ${f}, dame un segundito.`, `Va, ${f}, ahorita te la tengo.`],
    ready: [`¡Listo, ${f}!`, `Ya quedó, ${f}.`, `Aquí está, ${f}.`],
    go: [`Va, ${f}.`, `Bien, ${f}.`],
  };
}

const pickFrom = (list: string[], pick: number): string => list[Math.abs(Math.trunc(pick)) % list.length];

/** What he says the moment the owner stops talking, while the invoice is being worked out. */
export const ack = (t: Tone, pick = Math.floor(Math.random() * 3)): string => pickFrom(lines(t).ack, pick);

/**
 * One of Loro's standard lines in his own manner: the stiff opener ("Listo.", "Bien.", "No te
 * escuché.") becomes the way he'd say it. Everything after the opener is left exactly as it was.
 * A line that is already in his manner, or isn't one of his standard ones, comes back unchanged.
 */
export function flavor(line: string, t: Tone, pick = Math.floor(Math.random() * 6)): string {
  const f = friend(t);
  // Neutral Spanish and English keep the standard wording as it is.
  if (!f) return line;
  const l = lines(t);
  const swaps: [string, string][] = [
    ["Listo. ", pickFrom(l.ready, pick) + " "],
    ["Bien. ", pickFrom(l.go, pick) + " "],
    ["No te escuché. ", `No te escuché, ${f}. `],
    ["Necesito un poco más. ", `Necesito un poco más, ${f}. `],
    ["No te entendí. ", `No te entendí, ${f}. `],
    ["No escuché un trabajo. ", `No escuché un trabajo, ${f}. `],
  ];
  for (const [from, to] of swaps) if (line.startsWith(from)) return to + line.slice(from.length);
  return line;
}
