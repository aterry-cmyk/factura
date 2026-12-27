import { addDays, daysBetween } from "./money";
import type { Doc, FollowUpKind, Lang } from "./types";

/** After this many messages about one document the app stops; a person should call at that point. */
export const MAX_REMINDERS = 8;

/** Days after sending when Loro writes if the client still hasn't opened it. */
export const UNOPENED_DAYS = [2, 5] as const;
/** An estimate's "valid until" is near: Loro writes once, from this many days before through that day. */
export const EXPIRING_DAYS = 2;
/** How far ahead `nextFollowUp` looks for the day of the next message. */
const LOOK_AHEAD_DAYS = 120;

/**
 * The day follow-ups went live. A document sent before it keeps only what it already had: a
 * reminder on the due date and every `reminderDays` after (invoices). The new steps (not opened,
 * the day before it's due, an estimate about to expire) are for documents sent from this day on,
 * so nobody's older clients get a message out of the blue. FOLLOW_UPS_SINCE overrides it (tests).
 */
export const FOLLOW_UPS_LIVE = "2026-12-27";
export const followUpsSince = (): string => {
  const v = typeof process !== "undefined" ? process.env.FOLLOW_UPS_SINCE : undefined;
  return v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : FOLLOW_UPS_LIVE;
};

export type FollowDoc = Pick<
  Doc,
  "kind" | "status" | "issueDate" | "dueDate" | "reminderDays" | "reminderCount" | "lastReminderAt" | "customer" | "sentAt" | "viewCount" | "followUpsOn" | "followUpsSent"
>;

/** Sent before follow-ups existed (by the day it was sent, or its own date when that wasn't kept). */
export const sentBeforeFollowUps = (doc: Pick<Doc, "sentAt" | "issueDate">, since = followUpsSince()): boolean =>
  (doc.sentAt ? doc.sentAt.slice(0, 10) : doc.issueDate) < since;

/**
 * Whether Loro follows this document up at all: the owner's switch, and for an invoice its
 * "remind every N days" (0 = never). An estimate is never owed, so it carries no interval of its own.
 */
export const followUpsOn = (doc: Pick<Doc, "kind" | "reminderDays" | "followUpsOn">): boolean =>
  doc.followUpsOn !== false && (doc.kind === "estimate" || doc.reminderDays > 0);

/**
 * Why Loro would write to the client about this document on `day`, or null when it wouldn't.
 * One reason at most, the one about money first:
 *   overdue   every `reminderDays` after the due date (or after the last "due"/"overdue" message)
 *   due       on the due date
 *   due_soon  the day before the due date
 *   expiring  once, from two days before an estimate's "valid until" through that day
 *   unopened  2 days after it was sent, and once more at 5, while the client hasn't opened it
 * Never on the day it was sent, never for a draft, paid, void or accepted document, never without
 * a phone or an email, and never past the limit. A document sent before follow-ups went live
 * (FOLLOW_UPS_LIVE) gets only "due" and "overdue".
 */
export function followUpDue(doc: FollowDoc, day: string): FollowUpKind | null {
  if (doc.status !== "sent" || !followUpsOn(doc)) return null;
  if (doc.reminderCount >= MAX_REMINDERS) return null;
  if (!doc.customer?.email && !doc.customer?.phone) return null;
  const sentDay = doc.sentAt ? doc.sentAt.slice(0, 10) : null;
  if (sentDay && daysBetween(sentDay, day) <= 0) return null;
  const sent = doc.followUpsSent ?? [];
  const has = (k: FollowUpKind) => sent.some((f) => f.kind === k);
  const toDue = daysBetween(day, doc.dueDate); // > 0 before the due date, 0 on it, < 0 after
  // An older document: only the reminders it always had (the due date, and after).
  const older = sentBeforeFollowUps(doc);
  if (older && doc.kind !== "invoice") return null;

  if (doc.kind === "invoice") {
    if (toDue < 0) {
      // From the due date, or the last message about it being due, whichever is later. A document
      // reminded before follow-ups existed has only its last reminder's day to go by.
      const about = sent.filter((f) => f.kind === "due" || f.kind === "overdue").map((f) => f.on);
      if (!sent.length && doc.lastReminderAt) about.push(doc.lastReminderAt.slice(0, 10));
      const anchor = about.reduce((a, b) => (b > a ? b : a), doc.dueDate);
      if (daysBetween(anchor, day) >= doc.reminderDays) return "overdue";
    }
    if (toDue === 0 && !has("due")) return "due";
    if (toDue === 1 && !has("due_soon") && !older) return "due_soon";
  } else if (toDue >= 0 && toDue <= EXPIRING_DAYS && !has("expiring")) {
    return "expiring";
  }

  if (sentDay && !older && (doc.viewCount ?? 0) === 0) {
    const since = daysBetween(sentDay, day);
    const already = sent.filter((f) => f.kind === "unopened").length;
    // An invoice past its due date is told so instead; an estimate past "valid until" is left alone.
    if (toDue >= 0 && already < UNOPENED_DAYS.length && since >= UNOPENED_DAYS[already]) return "unopened";
  }
  return null;
}

/**
 * The next day Loro would write about this document, and why, assuming nothing changes (the client
 * doesn't open or pay it). Uses the job's own rule day by day, so the page never promises a
 * message the job wouldn't send. null when nothing more is planned.
 */
export function nextFollowUp(doc: FollowDoc, today: string): { on: string; kind: FollowUpKind } | null {
  if (doc.status !== "sent" || !followUpsOn(doc)) return null;
  // One message a day at most: if one went out today, the next can't be before tomorrow.
  const wroteToday = (doc.followUpsSent ?? []).some((f) => f.on === today) || doc.lastReminderAt?.slice(0, 10) === today;
  for (let i = wroteToday ? 1 : 0; i <= LOOK_AHEAD_DAYS; i++) {
    const day = addDays(today, i);
    const kind = followUpDue(doc, day);
    if (kind) return { on: day, kind };
  }
  return null;
}

export interface FollowUpState {
  on: boolean;
  sent: number;
  next: { on: string; kind: FollowUpKind } | null;
}

/** What the document's page and the phone app show under "Seguimiento automático". */
export function followUpState(doc: FollowDoc, today: string): FollowUpState {
  return { on: followUpsOn(doc), sent: doc.reminderCount, next: nextFollowUp(doc, today) };
}

/** The most pressing first: overdue (the longest overdue first), due, due soon, expiring, unopened. */
const RANK: Record<FollowUpKind, number> = { overdue: 0, due: 1, due_soon: 2, expiring: 3, unopened: 4 };

/**
 * Today's messages: of every document that is due for one, at most one per client, the one that
 * matters most. A client who already heard from the business today is skipped altogether.
 */
export function pickFollowUps<T extends { doc: Doc; client: string }>(
  candidates: T[],
  today: string,
  heardToday: ReadonlySet<string>,
): (T & { kind: FollowUpKind })[] {
  const best = new Map<string, T & { kind: FollowUpKind }>();
  for (const c of candidates) {
    if (heardToday.has(c.client)) continue;
    const kind = followUpDue(c.doc, today);
    if (!kind) continue;
    const cur = best.get(c.client);
    if (!cur || before({ ...c, kind }, cur)) best.set(c.client, { ...c, kind });
  }
  return [...best.values()];
}

function before(a: { doc: Doc; kind: FollowUpKind }, b: { doc: Doc; kind: FollowUpKind }): boolean {
  if (RANK[a.kind] !== RANK[b.kind]) return RANK[a.kind] < RANK[b.kind];
  if (a.doc.dueDate !== b.doc.dueDate) return a.doc.dueDate < b.doc.dueDate;
  return a.doc.totalCents > b.doc.totalCents;
}

/** The words after "Loro le escribe el 3 de enero: …" on the website (the apps have their own). */
export function followUpReason(kind: FollowUpKind, docKind: Doc["kind"], lang: Lang): string {
  const es = lang === "es";
  switch (kind) {
    case "unopened": return es ? (docKind === "invoice" ? "porque todavía no la ha abierto" : "porque todavía no lo ha abierto") : "because they haven't opened it yet";
    case "due_soon": return es ? "un día antes de que venza" : "the day before it's due";
    case "due": return es ? "el día que vence" : "the day it's due";
    case "overdue": return es ? "porque ya venció" : "because it's past due";
    case "expiring": return es ? "antes de que venza el estimado" : "before the estimate expires";
  }
}
