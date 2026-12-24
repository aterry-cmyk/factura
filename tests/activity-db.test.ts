import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import postgres from "postgres";

// The console's activity numbers against a real Postgres (TEST_DATABASE_URL; wiped), on known rows.
const url = process.env.TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;

suite("activity", () => {
  let store: typeof import("@/lib/store");
  let activity: typeof import("@/lib/activity");
  const db = url ? postgres(url, { max: 1, onnotice: () => {} }) : null!;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    await db.unsafe(readFileSync("db/schema.sql", "utf8"));
    store = await import("@/lib/store");
    activity = await import("@/lib/activity");
  });
  beforeEach(async () => {
    await db`truncate events, documents, customers, usage_events, sessions, auth_tokens, auth_attempts, memberships, users, accounts restart identity cascade`;
    await db`delete from settings`;
  });
  afterAll(async () => {
    await db.end();
    const { sql } = await import("@/lib/db");
    await sql().end();
  });

  async function business(name: string, person: string | null, daysOld: number, onboarded: boolean) {
    const [a] = await db`insert into accounts (name, created_at) values (${name}, now() - ${`${daysOld} days`}::interval) returning id`;
    await db`insert into settings (account_id, business_name, onboarded) values (${a.id}, ${name}, ${onboarded})`;
    if (!person) return { accountId: String(a.id), userId: "" };
    const [u] = await db`insert into users (email, name, password_hash) values (${`${person.toLowerCase()}@example.com`}, ${person}, 'x') returning id`;
    await db`insert into memberships (account_id, user_id, role) values (${a.id}, ${u.id}, 'owner')`;
    return { accountId: String(a.id), userId: String(u.id) };
  }
  const draft = (kind: "invoice" | "estimate", customer: string) => ({
    kind, lang: "es" as const,
    customer: { name: customer, company: "", email: "juan@example.com", phone: "+13015550100" },
    business: { name: "B", ownerName: "", address: "", phone: "", email: "", website: "" },
    items: [{ description: "Trabajo", quantity: 1, unitPriceCents: 10000, source: "said" as const }],
    state: "MD", taxRate: 0, dueDays: 15, reminderDays: 7, lateFee: { type: "none" as const }, paymentMethods: {}, notes: "", transcript: "",
  });
  const did = (who: { accountId: string; userId: string }, kind: string, platform: string, ago: string, detail = "") =>
    db`insert into activity_events (account_id, user_id, kind, platform, detail, created_at, day)
      values (${who.accountId}, ${who.userId}, ${kind}, ${platform}, ${detail}, now() - ${ago}::interval, ((now() - ${ago}::interval) at time zone 'utc')::date)`;

  /** Four businesses with people (and one nobody claimed), with what each did and when. */
  async function world() {
    const A = await business("Pintura Hernández", "Jose", 2, true);
    const B = await business("Techos López", "Ana", 3, true);
    const C = await business("Carla Remodeling", "Carla", 5, false);
    const D = await business("Viejo y Hermanos", "Dora", 40, true);
    await business("Sin dueño", null, 1, true);
    // A: an invoice made on the website by José, sent and paid; and an estimate still a draft.
    const a1 = await store.createDocument(A.accountId, draft("invoice", "Juan"), { today: "2026-12-20", platform: "web", userId: A.userId });
    await store.recordEvent(a1.id, "sent_email", "juan@example.com");
    await store.markSent(a1.id);
    await store.setStatus(A.accountId, a1.id, "paid");
    const a2 = await store.createDocument(A.accountId, draft("estimate", "Juan"), { today: "2026-12-20" });
    // B: one invoice, sent, not paid, made two days ago.
    const b1 = await store.createDocument(B.accountId, draft("invoice", "Luis"), { today: "2026-12-18" });
    await store.markSent(b1.id);
    await db`update documents set created_at = now() - interval '2 days' where id = ${b1.id}`;
    // D (an old business): one invoice marked paid without ever being sent from the app.
    const d1 = await store.createDocument(D.accountId, draft("invoice", "Rosa"), { today: "2026-12-20" });
    await store.setStatus(D.accountId, d1.id, "paid");

    await did(A, "app_open", "ios", "2 hours");
    await did(A, "voice_turn", "ios", "3 hours", "job");
    await did(A, "signed_in", "web", "3 days", "email");
    await did(B, "whatsapp_message", "whatsapp", "5 hours", "voice");
    await did(B, "app_open", "android", "10 days");
    await did(C, "signed_up", "web", "5 days", "phone");
    await did(D, "app_open", "ios", "20 days");
    await did(D, "app_open", "web", "40 days");
    return { A, B, C, D, a1, a2, b1, d1 };
  }

  it("keeps 'opened the app' to once a day per person and platform, and 'finished setup' to once per business", async () => {
    const A = await business("Pintura Hernández", "Jose", 1, true);
    for (let i = 0; i < 3; i++) await activity.recordActivity({ accountId: A.accountId, userId: A.userId, kind: "app_open", platform: "ios", appVersion: "1.2" });
    await activity.recordActivity({ accountId: A.accountId, userId: A.userId, kind: "app_open", platform: "web" });
    await activity.recordActivity({ accountId: A.accountId, userId: null, kind: "app_open", platform: "web" });
    await activity.recordActivity({ accountId: A.accountId, userId: A.userId, kind: "setup_done", platform: "ios" });
    await activity.recordActivity({ accountId: A.accountId, userId: A.userId, kind: "setup_done", platform: "web" });
    await activity.recordActivity({ accountId: A.accountId, userId: A.userId, kind: "voice_turn", platform: "ios", detail: "chat" });
    await activity.recordActivity({ accountId: A.accountId, userId: A.userId, kind: "voice_turn", platform: "ios", detail: "job" });
    const rows = await db`select kind, platform, app_version, count(*)::int as n from activity_events group by 1, 2, 3 order by 1, 2`;
    expect(rows.map((r) => [r.kind, r.platform, r.app_version, r.n])).toEqual([
      ["app_open", "ios", "1.2", 1], ["app_open", "web", "", 1], ["setup_done", "ios", "", 1], ["voice_turn", "ios", "", 2],
    ]);
    // Yesterday's opening doesn't stop today's.
    await db`update activity_events set day = day - 1, created_at = created_at - interval '1 day' where kind = 'app_open' and platform = 'ios'`;
    await activity.recordActivity({ accountId: A.accountId, userId: A.userId, kind: "app_open", platform: "ios" });
    expect((await db`select count(*)::int as n from activity_events where kind = 'app_open' and platform = 'ios'`)[0].n).toBe(2);
    // A record that can't be written is logged, never thrown.
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(activity.noteActivity({ accountId: "00000000-0000-0000-0000-000000000000", userId: null, kind: "signed_in", platform: "web" })).resolves.toBeUndefined();
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it("counts who was active in the last day, week and month, in all and by platform", async () => {
    const { A } = await world();
    const c = await activity.activeCounts();
    // Day: José (app, voice, made a document) and Ana (WhatsApp). Week: + Carla (signed up). Month: + Dora.
    expect([c.day, c.week, c.month]).toEqual([2, 3, 4]);
    expect(c.byPlatform).toEqual([
      { platform: "ios", day: 1, week: 1, month: 2 }, // José; Dora 20 days ago
      { platform: "android", day: 0, week: 0, month: 1 }, // Ana 10 days ago
      { platform: "web", day: 1, week: 2, month: 2 }, // José made a document today and signed in 3 days ago; Carla
      { platform: "whatsapp", day: 1, week: 1, month: 1 }, // Ana
    ]);
    const one = await activity.activeCounts(new Date(), A.accountId);
    expect([one.day, one.week, one.month]).toEqual([1, 1, 1]);
  });

  it("has zeros, not guesses, when nothing was recorded", async () => {
    const c = await activity.activeCounts();
    expect([c.day, c.week, c.month]).toEqual([0, 0, 0]);
    expect(c.byPlatform.every((p) => p.day + p.week + p.month === 0)).toBe(true);
    expect(await activity.funnel(7)).toEqual({ signedUp: 0, setupDone: 0, firstDocument: 0, firstSent: 0, firstPaid: 0 });
    expect(await activity.activityFeed()).toEqual([]);
    const days = await activity.documentsPerDay(7);
    expect(days).toHaveLength(8);
    expect(days.every((d) => d.invoices === 0 && d.estimates === 0)).toBe(true);
  });

  it("counts the funnel from sign-up to first payment", async () => {
    await world();
    // Signed up this week: A, B, C (the unclaimed account isn't a sign-up; D is 40 days old).
    expect(await activity.funnel(7)).toEqual({ signedUp: 3, setupDone: 2, firstDocument: 2, firstSent: 2, firstPaid: 1 });
    expect(await activity.funnel(1)).toEqual({ signedUp: 0, setupDone: 0, firstDocument: 0, firstSent: 0, firstPaid: 0 });
    // Ever: D too, which was paid without sending from the app.
    expect(await activity.funnel(null)).toEqual({ signedUp: 4, setupDone: 3, firstDocument: 3, firstSent: 2, firstPaid: 2 });
  });

  it("counts documents made per day, by kind", async () => {
    const { A } = await world();
    const days = await activity.documentsPerDay(7);
    const today = new Date().toISOString().slice(0, 10);
    const twoAgo = new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10);
    expect(days).toHaveLength(8);
    expect(days.at(-1)).toEqual({ day: today, invoices: 2, estimates: 1 });
    expect(days.find((d) => d.day === twoAgo)).toEqual({ day: twoAgo, invoices: 1, estimates: 0 });
    expect(days.reduce((n, d) => n + d.invoices + d.estimates, 0)).toBe(4);
    expect((await activity.documentsPerDay(7, new Date(), A.accountId)).at(-1)).toEqual({ day: today, invoices: 1, estimates: 1 });
  });

  it("reads people's activity and their documents' history as one feed, without a client's contact details", async () => {
    const { A, a1 } = await world();
    const feed = await activity.activityFeed({ accountId: A.accountId });
    // Newest first: the document's history from a moment ago, then what José did hours and days ago.
    expect(feed.map((f) => f.kind).sort()).toEqual(["app_open", "created", "created", "paid", "sent_email", "signed_in", "voice_turn"]);
    expect(feed.map((f) => f.at)).toEqual([...feed.map((f) => f.at)].sort().reverse());
    expect(feed.slice(-3).map((f) => [f.kind, f.platform, f.detail])).toEqual([["app_open", "ios", ""], ["voice_turn", "ios", "job"], ["signed_in", "web", "email"]]);
    const made = feed.find((f) => f.kind === "created" && f.document?.id === a1.id)!;
    expect(made).toMatchObject({ platform: "web", person: "Jose", business: "Pintura Hernández", document: { number: "F-0001", kind: "invoice" } });
    expect(feed.filter((f) => f.kind === "created")).toHaveLength(2);
    expect(JSON.stringify(feed)).not.toContain("juan@example.com");
    expect(feed.every((f) => f.accountId === A.accountId)).toBe(true);

    const all = await activity.activityFeed({ limit: 5 });
    expect(all).toHaveLength(5);
    expect(new Set((await activity.activityFeed()).map((f) => f.business))).toEqual(new Set(["Pintura Hernández", "Techos López", "Carla Remodeling", "Viejo y Hermanos"]));
  });

  it("says when each person of a business was last seen, and from where", async () => {
    const { A, B } = await world();
    const seen = await activity.peopleSeen(A.accountId);
    expect(seen.get(A.userId)).toMatchObject({ platform: "ios" });
    expect(seen.has(B.userId)).toBe(false);
    expect((await activity.peopleSeen(B.accountId)).get(B.userId)).toMatchObject({ platform: "whatsapp" });
  });
});
