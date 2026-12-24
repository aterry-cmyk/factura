import type { Lang } from "./types";

/**
 * The owner's country sets the Spanish the app listens for and speaks in. The voice is the
 * device's own (speechSynthesis); a device that has no voice for that country uses another Spanish
 * voice, and the settings page says so rather than pretending.
 */
// azure: the natural voices Azure Speech has for that country (learn.microsoft.com, language
// support → text to speech), a woman's and a man's. Used when AZURE_SPEECH_KEY is set.
export const COUNTRIES: { code: string; locale: string; es: string; en: string; azure: { female: string; male: string } }[] = [
  { code: "US", locale: "es-US", es: "Estados Unidos", en: "United States", azure: { female: "es-US-PalomaNeural", male: "es-US-AlonsoNeural" } },
  { code: "MX", locale: "es-MX", es: "México", en: "Mexico", azure: { female: "es-MX-DaliaNeural", male: "es-MX-JorgeNeural" } },
  { code: "PR", locale: "es-PR", es: "Puerto Rico", en: "Puerto Rico", azure: { female: "es-PR-KarinaNeural", male: "es-PR-VictorNeural" } },
  { code: "DO", locale: "es-DO", es: "República Dominicana", en: "Dominican Republic", azure: { female: "es-DO-RamonaNeural", male: "es-DO-EmilioNeural" } },
  { code: "CU", locale: "es-CU", es: "Cuba", en: "Cuba", azure: { female: "es-CU-BelkysNeural", male: "es-CU-ManuelNeural" } },
  { code: "GT", locale: "es-GT", es: "Guatemala", en: "Guatemala", azure: { female: "es-GT-MartaNeural", male: "es-GT-AndresNeural" } },
  { code: "SV", locale: "es-SV", es: "El Salvador", en: "El Salvador", azure: { female: "es-SV-LorenaNeural", male: "es-SV-RodrigoNeural" } },
  { code: "HN", locale: "es-HN", es: "Honduras", en: "Honduras", azure: { female: "es-HN-KarlaNeural", male: "es-HN-CarlosNeural" } },
  { code: "NI", locale: "es-NI", es: "Nicaragua", en: "Nicaragua", azure: { female: "es-NI-YolandaNeural", male: "es-NI-FedericoNeural" } },
  { code: "CO", locale: "es-CO", es: "Colombia", en: "Colombia", azure: { female: "es-CO-SalomeNeural", male: "es-CO-GonzaloNeural" } },
  { code: "VE", locale: "es-VE", es: "Venezuela", en: "Venezuela", azure: { female: "es-VE-PaolaNeural", male: "es-VE-SebastianNeural" } },
  { code: "EC", locale: "es-EC", es: "Ecuador", en: "Ecuador", azure: { female: "es-EC-AndreaNeural", male: "es-EC-LuisNeural" } },
  { code: "PE", locale: "es-PE", es: "Perú", en: "Peru", azure: { female: "es-PE-CamilaNeural", male: "es-PE-AlexNeural" } },
  { code: "AR", locale: "es-AR", es: "Argentina", en: "Argentina", azure: { female: "es-AR-ElenaNeural", male: "es-AR-TomasNeural" } },
];

const ENGLISH_AZURE = { female: "en-US-JennyNeural", male: "en-US-GuyNeural" };

/**
 * Voices the owner can pick by ear in Settings. "hd": Azure's newest, most natural voices (they
 * breathe and pause like a person). Only the ones this Azure account really has are offered
 * (lib/azure-speech.ts availableVoices); the name is checked against this list, never taken as sent.
 */
export interface VoiceChoice { name: string; locale: string; label: string; gender: VoiceGender; hd: boolean; es: string; en: string; provider?: "azure" | "openai" }

/**
 * OpenAI's voices ("openai:<voice>:<accent>"): one voice can be told how to speak, so Loro speaks
 * US Latino Spanish by default, or with the accent of the owner's own country.
 */
export const OPENAI_CHOICES: VoiceChoice[] = [
  { name: "openai:cedar:us", locale: "es-US", label: "Cedar", gender: "male", hd: true, es: "Latino de EE. UU. · el más natural", en: "US Latino · most natural", provider: "openai" },
  { name: "openai:marin:us", locale: "es-US", label: "Marin", gender: "female", hd: true, es: "Latina de EE. UU. · la más natural", en: "US Latina · most natural", provider: "openai" },
  { name: "openai:cedar:local", locale: "es-US", label: "Cedar", gender: "male", hd: true, es: "Con el acento de tu país", en: "With your country's accent", provider: "openai" },
  { name: "openai:marin:local", locale: "es-US", label: "Marin", gender: "female", hd: true, es: "Con el acento de tu país", en: "With your country's accent", provider: "openai" },
  { name: "openai:ash:us", locale: "es-US", label: "Ash", gender: "male", hd: false, es: "Latino de EE. UU. · firme", en: "US Latino · steady", provider: "openai" },
  { name: "openai:coral:us", locale: "es-US", label: "Coral", gender: "female", hd: false, es: "Latina de EE. UU. · alegre", en: "US Latina · cheerful", provider: "openai" },
  { name: "openai:cedar:en", locale: "en-US", label: "Cedar", gender: "male", hd: true, es: "Inglés · el más natural", en: "English · most natural", provider: "openai" },
  { name: "openai:marin:en", locale: "en-US", label: "Marin", gender: "female", hd: true, es: "Inglés · la más natural", en: "English · most natural", provider: "openai" },
];
/** Loro's voice with OpenAI for someone in the US who picked no other: US Latino, natural. */
export const LORO_OPENAI_VOICE = { es: "openai:cedar:us", en: "openai:cedar:en" } as const;

/**
 * True when Loro talks the way people do in the owner's own country (accent and everyday words),
 * rather than in neutral US Latino Spanish: he chose a "your country's accent" voice, or he chose
 * no voice and said he's from somewhere other than the US.
 */
export function speaksLocal(lang: Lang, country: string, picked?: string | null): boolean {
  if (lang !== "es") return false;
  const known = COUNTRIES.some((c) => c.code === country) && country !== "US";
  const chosen = voiceChoice(picked);
  if (chosen?.provider === "openai" && chosen.locale.startsWith("es")) return known && chosen.name.endsWith(":local");
  return known;
}

/** How OpenAI should speak: the accent and the manner. Never anything the owner typed. */
export function openaiInstructions(name: string, country: string, lang: Lang): string {
  const accent = name.split(":")[2];
  // The manner matters as much as the accent: a friend from the trade on the phone, never an
  // announcer or a "virtual assistant". That is what stops it sounding like a machine.
  if (lang === "en" || accent === "en")
    return "You are Loro, a contractor's buddy who helps him with his invoices. You are in the middle of a phone call with a friend from the job site, answering him: relaxed, warm, a little playful, smiling as you talk. Speak the way people really talk: the melody goes up and down, some words run together, a tiny pause before the important part, a lift at the end of a question. Do not read: say it as if you just thought of it. Never like an announcer, a narrator, a commercial or a virtual assistant, and never the same tune twice. Easy, lively pace, never slow or drawn out. Say dollar amounts in full and clearly.";
  const place = COUNTRIES.find((c) => c.code === country) ?? COUNTRIES[0];
  const how =
    accent === "local" && place.code !== "US"
      ? `Habla como alguien de ${place.es}: con su acento, su cadencia y su manera de decir las cosas, como se habla allá entre amigos`
      : "Habla en español latino como alguien que vive en Estados Unidos, con acento latino neutro";
  return `Eres Loro, el compa que le ayuda a un contratista con sus facturas. ${how}. Estás a media llamada con un amigo del oficio y le estás contestando: relajado, cálido, con chispa, sonriendo mientras hablas. Habla como habla la gente de verdad: la voz sube y baja, algunas palabras se juntan, una pausita antes de lo importante, la pregunta sube al final. No leas: dilo como si se te acabara de ocurrir. Nunca como locutor, narrador, comercial ni asistente virtual, y nunca con la misma tonada dos veces. Ritmo ágil y natural, nunca lento ni arrastrado. Di los montos en dólares completos y claros.`;
}

export const VOICE_CHOICES: VoiceChoice[] = [
  { name: "es-MX-Ximena:DragonHDLatestNeural", locale: "es-MX", label: "Ximena", gender: "female", hd: true, es: "Mexicana · muy natural", en: "Mexican · very natural" },
  { name: "es-MX-Tristan:DragonHDLatestNeural", locale: "es-MX", label: "Tristán", gender: "male", hd: true, es: "Mexicano · muy natural", en: "Mexican · very natural" },
  { name: "es-US-PalomaNeural", locale: "es-US", label: "Paloma", gender: "female", hd: false, es: "Latina de EE. UU. · cálida", en: "US Latina · warm" },
  { name: "es-US-AlonsoNeural", locale: "es-US", label: "Alonso", gender: "male", hd: false, es: "Latino de EE. UU. · tranquilo", en: "US Latino · calm" },
  { name: "es-MX-DaliaNeural", locale: "es-MX", label: "Dalia", gender: "female", hd: false, es: "Mexicana · clara", en: "Mexican · clear" },
  { name: "es-MX-JorgeNeural", locale: "es-MX", label: "Jorge", gender: "male", hd: false, es: "Mexicano · firme", en: "Mexican · steady" },
  { name: "es-MX-RenataNeural", locale: "es-MX", label: "Renata", gender: "female", hd: false, es: "Mexicana · joven", en: "Mexican · young" },
  { name: "es-MX-LibertoNeural", locale: "es-MX", label: "Liberto", gender: "male", hd: false, es: "Mexicano · amable", en: "Mexican · friendly" },
  { name: "es-CO-SalomeNeural", locale: "es-CO", label: "Salomé", gender: "female", hd: false, es: "Colombiana · suave", en: "Colombian · soft" },
  { name: "es-CO-GonzaloNeural", locale: "es-CO", label: "Gonzalo", gender: "male", hd: false, es: "Colombiano · cercano", en: "Colombian · friendly" },
  { name: "es-PE-CamilaNeural", locale: "es-PE", label: "Camila", gender: "female", hd: false, es: "Peruana", en: "Peruvian" },
  { name: "es-PE-AlexNeural", locale: "es-PE", label: "Alex", gender: "male", hd: false, es: "Peruano", en: "Peruvian" },
  { name: "es-AR-ElenaNeural", locale: "es-AR", label: "Elena", gender: "female", hd: false, es: "Argentina", en: "Argentine" },
  { name: "en-US-Ava:DragonHDLatestNeural", locale: "en-US", label: "Ava", gender: "female", hd: true, es: "Inglés · muy natural", en: "English · very natural" },
  { name: "en-US-Andrew:DragonHDLatestNeural", locale: "en-US", label: "Andrew", gender: "male", hd: true, es: "Inglés · muy natural", en: "English · very natural" },
  { name: "en-US-JennyNeural", locale: "en-US", label: "Jenny", gender: "female", hd: false, es: "Inglés", en: "English" },
  { name: "en-US-GuyNeural", locale: "en-US", label: "Guy", gender: "male", hd: false, es: "Inglés", en: "English" },
];
/** The voices for the app's language: Spanish voices for Spanish, English for English. */
export const voiceChoicesFor = (lang: Lang, provider: "azure" | "openai" = "azure"): VoiceChoice[] =>
  (provider === "openai" ? OPENAI_CHOICES : VOICE_CHOICES).filter((v) => v.locale.startsWith(lang));
export const voiceChoice = (name: unknown): VoiceChoice | undefined =>
  typeof name === "string" ? [...OPENAI_CHOICES, ...VOICE_CHOICES].find((v) => v.name === name) : undefined;

/**
 * The OpenAI voice for the owner: his pick if it's an OpenAI voice in his language. Otherwise
 * Loro's own, from what he answered at setup: a man's or a woman's voice, and the accent of his
 * country when it isn't the US (in the US, or when the country isn't known, US Latino).
 */
export function openaiVoiceFor(lang: Lang, picked?: string | null, country = "US", gender: "female" | "male" = "male"): VoiceChoice {
  const chosen = voiceChoice(picked);
  if (chosen?.provider === "openai" && chosen.locale.startsWith(lang)) return chosen;
  const who = gender === "female" ? "marin" : "cedar";
  const accent = lang === "en" ? "en" : speaksLocal(lang, country) ? "local" : "us";
  return voiceChoice(`openai:${who}:${accent}`) ?? voiceChoice(LORO_OPENAI_VOICE[lang])!;
}

export type VoiceGender = "female" | "male";
export const isGender = (g: unknown): g is VoiceGender => g === "female" || g === "male";

/** The Azure voice for the owner's country and choice; the app in English uses a US English voice. */
/** Loro's voice in Spanish when nobody picked another one. */
export const LORO_SPANISH_VOICE = { name: "es-US-AlonsoNeural", locale: "es-US" } as const;

export function azureVoiceFor(country: string, lang: Lang, gender: VoiceGender, picked?: string | null): { name: string; locale: string } {
  const chosen = voiceChoice(picked);
  if (chosen && chosen.provider !== "openai" && chosen.locale.startsWith(lang)) return { name: chosen.name, locale: chosen.locale };
  if (lang === "en") return { name: ENGLISH_AZURE[gender], locale: "en-US" };
  // Loro's own voice: US Latino and natural, whatever the country (Alvaro's choice, Dec 2026).
  // Another voice is picked in Settings, never from the country.
  void country;
  return { ...LORO_SPANISH_VOICE };
}

/** "es-MX-DaliaNeural" → "Dalia"; a voice from the list by its label. */
export const azureVoiceLabel = (name: string): string => voiceChoice(name)?.label ?? /-([A-Z][a-z]+)Neural$/.exec(name)?.[1] ?? name;

export const DEFAULT_COUNTRY = "US";

export const isCountry = (code: unknown): code is string =>
  typeof code === "string" && COUNTRIES.some((c) => c.code === code);

export const countryName = (code: string, lang: Lang): string =>
  COUNTRIES.find((c) => c.code === code)?.[lang] ?? code;

/** The locale to listen and speak in. The app in English is US English whatever the country. */
export function localeFor(country: string, lang: Lang): string {
  if (lang === "en") return "en-US";
  return COUNTRIES.find((c) => c.code === country)?.locale ?? "es-US";
}

export interface VoiceLike {
  lang: string;
  name: string;
  localService?: boolean;
}

const norm = (l: string) => l.replace("_", "-").toLowerCase();

// Apple's character voices (listed for every language) sound like toys; a real person's voice
// such as Paulina or a Google/neural voice should always win over them.
const NOVELTY = /^(eddy|flo|grandma|grandpa|reed|rocko|sandy|shelley|albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox)\b/i;
const NATURAL = /premium|enhanced|natural|neural|google/i;

/** Lower is better: natural voices, then ordinary ones, then novelty; on-device before online. */
function quality(v: VoiceLike): number {
  const sound = NATURAL.test(v.name) ? 0 : NOVELTY.test(v.name) ? 2 : 1;
  return sound * 2 + (v.localService ? 0 : 1);
}

/**
 * The best voice the device has for this locale. "exact": that country's accent. "language": another
 * voice in the same language (es-US, then es-MX, then any). "none": nothing to speak with.
 */
export function pickVoice<V extends VoiceLike>(voices: V[], locale: string): { voice: V | null; match: "exact" | "language" | "none" } {
  const want = norm(locale);
  const lang = want.split("-")[0];
  const rank = quality;
  const exact = voices.filter((v) => norm(v.lang) === want).sort((a, b) => rank(a) - rank(b));
  if (exact.length) return { voice: exact[0], match: "exact" };
  const near = voices.filter((v) => norm(v.lang).split("-")[0] === lang);
  const order = lang === "es" ? ["es-us", "es-mx", "es-419"] : ["en-us"];
  near.sort((a, b) => {
    const ia = order.indexOf(norm(a.lang));
    const ib = order.indexOf(norm(b.lang));
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || rank(a) - rank(b);
  });
  return near.length ? { voice: near[0], match: "language" } : { voice: null, match: "none" };
}

/** Money as it should be heard: no ".00" for whole dollars, which voices read out as "punto cero cero". */
export function spokenMoney(cents: number, lang: Lang): string {
  return new Intl.NumberFormat(lang === "es" ? "es-US" : "en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(cents / 100);
}

const MAX_SPOKEN_ITEMS = 4;

/**
 * What the app says after it understood a request. Every amount comes from the items on screen,
 * never from anything the model wrote as text.
 */
export function spokenSummary(opts: {
  lang: Lang;
  kind: "invoice" | "estimate";
  customerName: string;
  items: { description: string; quantity: number; unitPriceCents: number; suggested: boolean }[];
  totalCents: number;
  questions: string[];
}): string {
  const es = opts.lang === "es";
  const doc = opts.kind === "invoice" ? (es ? "factura" : "invoice") : es ? "estimado" : "estimate";
  const who = opts.customerName ? (es ? ` para ${opts.customerName}` : ` for ${opts.customerName}`) : "";
  const lines = opts.items.slice(0, MAX_SPOKEN_ITEMS).map((i) => {
    const qty = i.quantity !== 1 ? `${i.quantity} × ` : "";
    const price = spokenMoney(Math.round(i.unitPriceCents), opts.lang);
    const note = i.suggested ? (es ? ", precio sugerido" : ", suggested price") : "";
    return `${i.description}, ${qty}${price}${note}`;
  });
  const more = opts.items.length - lines.length;
  if (more > 0) lines.push(es ? `y ${more} más` : `and ${more} more`);
  const parts = [
    `${es ? "Listo" : "Done"}. ${es ? (opts.kind === "invoice" ? "Una" : "Un") : "An"} ${doc}${who}: ${lines.join("; ")}.`,
    `${es ? "Total" : "Total"}: ${spokenMoney(opts.totalCents, opts.lang)}.`,
  ];
  if (opts.items.some((i) => i.suggested)) {
    parts.push(es ? "Revisa los precios sugeridos antes de seguir." : "Check the suggested prices before you continue.");
  }
  parts.push(...opts.questions);
  return parts.join(" ");
}
