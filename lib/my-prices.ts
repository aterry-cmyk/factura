import type { Lang } from "./types";
import { isTrade, tradeList, type Trade } from "./waitlist";

// "Mis precios": the contractor's own price list. Each line is a job he charges for, the unit he
// quotes it in and his price for one of those. Loro uses these when he doesn't say a price.
// Nothing here talks to the database (lib/my-prices-store.ts does), so the screens can use it too.

export const PRICE_UNITS = ["job", "hour", "day", "sqft", "lf", "room", "each"] as const;
export type PriceUnit = (typeof PRICE_UNITS)[number];

export interface PriceItem {
  id: string;
  description: string;
  unit: PriceUnit;
  unitPriceCents: number;
  /** The trade it's filed under, from the list in lib/waitlist.ts; "" for none. */
  trade: string;
}

/** A common job for his trade, offered with an empty price for him to fill in. Never carries a price. */
export interface PriceStarter {
  key: string;
  description: string;
  unit: PriceUnit;
  trade: string;
}

/** A line as it's sent to be saved. No id: a new line (or the one with the same job and unit). No trade: keep what it had. */
export interface PriceLine {
  id?: string;
  description: string;
  unit: PriceUnit;
  unitPriceCents: number;
  trade?: string;
}

export const MAX_LINES_PER_REQUEST = 100;
export const MAX_PRICES = 200;
export const MAX_PRICE_CENTS = 100_000_000;
export const TOO_MANY_PRICES = `items: Your list can have ${MAX_PRICES} prices at most.`;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isPriceId = (v: unknown): v is string => typeof v === "string" && UUID.test(v);
export const isPriceUnit = (v: unknown): v is PriceUnit => typeof v === "string" && (PRICE_UNITS as readonly string[]).includes(v);

const UNIT_NAMES: Record<Lang, Record<PriceUnit, string>> = {
  es: { job: "por trabajo", hour: "por hora", day: "por día", sqft: "por pie²", lf: "por pie lineal", room: "por cuarto", each: "cada uno" },
  en: { job: "per job", hour: "per hour", day: "per day", sqft: "per sq ft", lf: "per linear ft", room: "per room", each: "each" },
};
export const unitLabel = (unit: PriceUnit, lang: Lang): string => UNIT_NAMES[lang][unit];

/** A rate that only makes a total once he says how many: feet and hours. A room, a day or "each" is one unless he says more. */
export const isMeasured = (unit: PriceUnit): boolean => unit === "sqft" || unit === "lf" || unit === "hour";

/** The same job on the same unit, however it's capitalized: what the list allows once per business. */
export const priceKey = (v: { description: string; unit: string }): string => `${v.description.trim().toLowerCase()}|${v.unit}`;

/**
 * Checks the lines of one save: 1 to 100 of them, each with a description, a unit from the list and
 * a price of at least one cent (a number, or digits as text). Errors read "items.N.field: message".
 */
export function validatePriceLines(raw: unknown): { ok: true; value: PriceLine[] } | { ok: false; errors: string[] } {
  const list = Array.isArray(raw) ? raw : null;
  if (!list || list.length === 0) return { ok: false, errors: ["items: Add at least one price."] };
  if (list.length > MAX_LINES_PER_REQUEST) return { ok: false, errors: [`items: ${MAX_LINES_PER_REQUEST} prices at a time at most.`] };
  const errors: string[] = [];
  const seen = new Set<string>();
  const value = list.map((v, i): PriceLine => {
    const r = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
    const description = typeof r.description === "string" ? r.description.replace(/\s+/g, " ").trim() : "";
    if (!description) errors.push(`items.${i}.description: Every price needs a description.`);
    else if (description.length > 120) errors.push(`items.${i}.description: Keep the description under 120 characters.`);
    const unit = isPriceUnit(r.unit) ? r.unit : null;
    if (!unit) errors.push(`items.${i}.unit: Pick a unit from the list.`);
    const cents = typeof r.unitPriceCents === "number" ? r.unitPriceCents
      : typeof r.unitPriceCents === "string" && /^\d{1,9}$/.test(r.unitPriceCents.trim()) ? Number(r.unitPriceCents.trim()) : NaN;
    if (!(Number.isInteger(cents) && cents >= 1 && cents <= MAX_PRICE_CENTS)) errors.push(`items.${i}.unitPriceCents: The price must be between $0.01 and $1,000,000.`);
    if (r.id !== undefined && !isPriceId(r.id)) errors.push(`items.${i}.id: That price isn't in your list.`);
    if (r.trade !== undefined && r.trade !== "" && !isTrade(r.trade)) errors.push(`items.${i}.trade: Pick a trade from the list.`);
    if (description && unit) {
      const key = priceKey({ description, unit });
      if (seen.has(key)) errors.push(`items.${i}.description: "${description}" is here twice with the same unit.`);
      seen.add(key);
    }
    return {
      ...(isPriceId(r.id) ? { id: r.id.toLowerCase() } : {}),
      description,
      unit: unit ?? "job",
      unitPriceCents: cents,
      ...(r.trade === "" || isTrade(r.trade) ? { trade: r.trade } : {}),
    };
  });
  return errors.length ? { ok: false, errors } : { ok: true, value };
}

// ---- Starter jobs ----

type Starter = [key: string, es: string, en: string, unit: PriceUnit];

// The jobs a contractor in each trade bills most, with the unit they are normally quoted in in the
// US. No prices: what he charges is his to say.
const STARTERS: Record<Trade, Starter[]> = {
  painting: [
    ["interior", "Pintura interior", "Interior painting", "sqft"],
    ["exterior", "Pintura exterior", "Exterior painting", "sqft"],
    ["room", "Pintura de un cuarto", "Paint one room", "room"],
    ["cabinets", "Pintura de gabinetes", "Cabinet painting", "job"],
    ["trim", "Pintura de molduras y zócalos", "Trim and baseboard painting", "lf"],
  ],
  remodeling: [
    ["kitchen", "Remodelación de cocina", "Kitchen remodel", "job"],
    ["bathroom", "Remodelación de baño", "Bathroom remodel", "job"],
    ["demolition", "Demolición", "Demolition", "job"],
    ["tile", "Instalación de azulejo", "Tile installation", "sqft"],
    ["door", "Instalación de puerta", "Door installation", "each"],
  ],
  roofing: [
    ["shingles", "Techo de tejas asfálticas (shingles)", "Asphalt shingle roof", "sqft"],
    ["tearoff", "Retiro de techo viejo", "Roof tear-off", "sqft"],
    ["repair", "Reparación de techo", "Roof repair", "job"],
    ["gutters", "Instalación de canaletas", "Gutter installation", "lf"],
    ["inspection", "Inspección de techo", "Roof inspection", "job"],
  ],
  landscaping: [
    ["mowing", "Corte de césped", "Lawn mowing", "job"],
    ["cleanup", "Limpieza de jardín", "Yard cleanup", "job"],
    ["sod", "Instalación de césped (sod)", "Sod installation", "sqft"],
    ["shrubs", "Poda de arbustos", "Shrub trimming", "hour"],
    ["tree", "Poda de árbol", "Tree trimming", "each"],
  ],
  cleaning: [
    ["house", "Limpieza de casa", "House cleaning", "job"],
    ["deep", "Limpieza profunda", "Deep cleaning", "job"],
    ["moveout", "Limpieza de mudanza", "Move-out cleaning", "job"],
    ["construction", "Limpieza después de construcción", "Post-construction cleaning", "sqft"],
    ["hourly", "Limpieza por hora", "Cleaning by the hour", "hour"],
  ],
  plumbing: [
    ["service", "Visita de plomería", "Plumbing service call", "job"],
    ["drain", "Destape de drenaje", "Drain cleaning", "job"],
    ["faucet", "Instalación de llave", "Faucet installation", "each"],
    ["toilet", "Instalación de inodoro", "Toilet installation", "each"],
    ["heater", "Instalación de calentador de agua", "Water heater installation", "job"],
  ],
  electrical: [
    ["outlet", "Instalación de tomacorriente", "Outlet installation", "each"],
    ["fixture", "Instalación de lámpara", "Light fixture installation", "each"],
    ["fan", "Instalación de ventilador de techo", "Ceiling fan installation", "each"],
    ["recessed", "Instalación de luz empotrada", "Recessed light installation", "each"],
    ["panel", "Cambio de panel eléctrico", "Electrical panel replacement", "job"],
  ],
  flooring: [
    ["vinyl", "Instalación de piso de vinilo (LVP)", "Vinyl plank (LVP) installation", "sqft"],
    ["hardwood", "Instalación de piso de madera", "Hardwood floor installation", "sqft"],
    ["tile", "Instalación de piso de azulejo", "Tile floor installation", "sqft"],
    ["removal", "Retiro de piso viejo", "Old floor removal", "sqft"],
    ["baseboard", "Instalación de zócalo", "Baseboard installation", "lf"],
  ],
  drywall: [
    ["hang", "Instalación de drywall", "Drywall hanging", "sqft"],
    ["finish", "Acabado de drywall (tape y mud)", "Drywall finishing (tape and mud)", "sqft"],
    ["texture", "Textura de pared o techo", "Wall or ceiling texture", "sqft"],
    ["popcorn", "Retiro de techo popcorn", "Popcorn ceiling removal", "sqft"],
    ["patch", "Reparación de hoyo en drywall", "Drywall patch", "each"],
  ],
  hvac: [
    ["diagnostic", "Diagnóstico de aire acondicionado", "AC diagnostic", "job"],
    ["tuneup", "Mantenimiento de aire acondicionado", "AC tune-up", "job"],
    ["install", "Instalación de sistema de aire acondicionado", "AC system installation", "job"],
    ["minisplit", "Instalación de mini split", "Mini-split installation", "each"],
    ["ducts", "Limpieza de ductos", "Duct cleaning", "job"],
  ],
  concrete: [
    ["slab", "Losa de concreto", "Concrete slab", "sqft"],
    ["driveway", "Entrada de concreto (driveway)", "Concrete driveway", "sqft"],
    ["sidewalk", "Banqueta de concreto", "Concrete sidewalk", "sqft"],
    ["removal", "Demolición y retiro de concreto", "Concrete removal", "sqft"],
    ["steps", "Escalones de concreto", "Concrete steps", "each"],
  ],
  other: [
    ["repair", "Reparación general", "General repair", "job"],
    ["install", "Instalación", "Installation", "each"],
    ["maintenance", "Mantenimiento", "Maintenance", "job"],
    ["haul", "Retiro de escombro", "Debris haul-away", "job"],
  ],
};

// For every business, whatever its trade: shown alone when he hasn't picked one, and once after his trades' jobs.
const GENERAL: Starter[] = [
  ["labor", "Mano de obra", "Labor", "hour"],
  ["visit", "Visita o diagnóstico", "Visit or diagnostic", "job"],
  ["day", "Día de trabajo", "Day of work", "day"],
];

/**
 * The jobs to offer him, with empty prices: his trades' common ones in the order he picked the
 * trades (saved joined by commas), then the general ones once. A job already in his list, in
 * either language, is left out.
 */
export function starterJobs(tradesCsv: string, lang: Lang, existing: { description: string; unit: string }[]): PriceStarter[] {
  const has = new Set(existing.map(priceKey));
  const out: PriceStarter[] = [];
  const add = (trade: string, group: string, list: Starter[]) => {
    for (const [key, es, en, unit] of list) {
      const description = lang === "es" ? es : en;
      if (has.has(priceKey({ description: es, unit })) || has.has(priceKey({ description: en, unit }))) continue;
      has.add(priceKey({ description, unit }));
      out.push({ key: `${group}.${key}`, description, unit, trade });
    }
  };
  for (const trade of tradeList(tradesCsv)) add(trade, trade, STARTERS[trade]);
  add("", "general", GENERAL);
  return out;
}
