// Measurements taken at the visit: each room or area as length × width (and the ceiling height when
// walls matter), in feet. Pure arithmetic: what the tape said, turned into the square feet the price
// book already prices by. Nothing here is a price.
import type { Lang } from "@/lib/types";
import { TRADES, type Answers } from "./pricebook";

/** One room or area as typed: free text for each side, so "12' 6\"" and "12.5" both work. */
export interface RoomInput { name: string; length: string; width: string; height: string }
export interface Room { name: string; length: number; width: number; height: number }

export const MAX_ROOMS = 12;
export const DEFAULT_CEILING = 8;

/**
 * Feet from what a tape reads: "12", "12.5", "12' 6\"", "12 ft 6 in", "12 6", "12-6", "6\"" (inches
 * alone). null when it isn't a measure or is out of range (over 500 ft).
 */
export function parseFeet(v: string): number | null {
  const s = v.trim().toLowerCase().replace(/,/g, ".").replace(/[’′]/g, "'").replace(/[”″]/g, '"').replace(/\b(pies|pie|feet|foot|ft)\b\.?/g, "'").replace(/\b(pulgadas|pulgada|pulg|inches|inch|in)\b\.?/g, '"').replace(/\s+/g, " ");
  if (!s) return null;
  let feet: number, inches = 0;
  const only = /^(\d+(?:\.\d+)?) ?"$/.exec(s);
  const both = /^(\d+(?:\.\d+)?) ?(?:'|-| ) ?(\d+(?:\.\d+)?) ?"?$/.exec(s);
  const one = /^(\d+(?:\.\d+)?) ?'?$/.exec(s);
  if (only) { feet = 0; inches = Number(only[1]); }
  else if (both) { feet = Number(both[1]); inches = Number(both[2]); }
  else if (one) feet = Number(one[1]);
  else return null;
  if (inches >= 12 && !only) return null;
  const total = Math.round((feet + inches / 12) * 100) / 100;
  return total > 0 && total <= 500 ? total : null;
}

/** The rooms that have both sides; the ceiling falls back to 8 ft. Rows still being typed are left out. */
export function rooms(list: RoomInput[]): Room[] {
  return list.slice(0, MAX_ROOMS).flatMap((r) => {
    const length = parseFeet(r.length), width = parseFeet(r.width);
    if (!length || !width) return [];
    return [{ name: r.name.replace(/\s+/g, " ").trim().slice(0, 40), length, width, height: parseFeet(r.height) ?? DEFAULT_CEILING }];
  });
}

export const floorOf = (r: Room) => r.length * r.width;
export const wallsOf = (r: Room) => 2 * (r.length + r.width) * r.height;

export function totals(list: Room[]): { rooms: number; floor: number; walls: number } {
  return { rooms: list.length, floor: Math.round(list.reduce((n, r) => n + floorOf(r), 0)), walls: Math.round(list.reduce((n, r) => n + wallsOf(r), 0)) };
}

/** What measuring changes for a project: "area" sets its square feet, "kitchen" its size, "walls" the paint, "note" is written down only. */
export type MeasureUse = "area" | "kitchen" | "walls" | "note";
export function measureUse(trade: string): MeasureUse | null {
  if (trade === "kitchen") return "kitchen";
  if (trade === "painting") return "walls";
  if (trade === "bathroom") return "note";
  return TRADES[trade]?.q.some((q) => q.id === "area" && q.type === "number") ? "area" : null;
}

/** The size the price book calls this kitchen. */
export const kitchenSize = (sqft: number): "s" | "m" | "l" => (sqft < 120 ? "s" : sqft <= 200 ? "m" : "l");

/**
 * The project's answers with the tape's numbers in them. Exact square feet, held inside what the
 * book's own question allows; with nothing measured the answers come back without the tape's keys.
 */
export function applyMeasure(trade: string, a: Answers, list: Room[]): Answers {
  const out: Answers = { ...a };
  delete out.sqft; delete out.walls; delete out.measured;
  const t = totals(list), use = measureUse(trade);
  if (!t.rooms || !use) return out;
  out.measured = t.rooms;
  if (use === "area") {
    const q = TRADES[trade].q.find((x) => x.id === "area");
    if (q?.type === "number") out.area = Math.min(q.max, Math.max(1, t.floor));
  } else if (use === "kitchen") {
    out.size = kitchenSize(t.floor);
    out.sqft = t.floor;
  } else if (use === "walls") {
    out.rooms = t.rooms;
    out.walls = t.walls;
  }
  return out;
}

const ft = (n: number) => {
  const whole = Math.floor(n + 1e-6), inches = Math.round((n - whole) * 12);
  return inches === 12 ? `${whole + 1}` : inches ? `${whole}' ${inches}"` : `${whole}`;
};

/** "Cocina 12 × 14 pies (168 pies²), techo 8 pies": one room the way the estimate's notes say it. */
export function roomText(r: Room, lang: Lang, withHeight: boolean): string {
  const es = lang === "es", sq = Math.round(floorOf(r)).toLocaleString("en-US");
  const size = `${ft(r.length)} × ${ft(r.width)} ${es ? "pies" : "ft"} (${sq} ${es ? "pies²" : "sq ft"})`;
  const h = withHeight ? `, ${es ? "techo" : "ceiling"} ${ft(r.height)} ${es ? "pies" : "ft"}` : "";
  return `${r.name ? `${r.name} ` : ""}${size}${h}`;
}

/** The measures taken for every project, as one line each for the estimate's notes. */
export function measureNotes(byTrade: Record<string, Room[]>, lang: Lang): string[] {
  return Object.entries(byTrade).flatMap(([trade, list]) => {
    if (!TRADES[trade] || !list.length) return [];
    const walls = measureUse(trade) === "walls";
    return [`${TRADES[trade].label[lang]}: ${list.map((r) => roomText(r, lang, walls)).join("; ")}`];
  });
}
