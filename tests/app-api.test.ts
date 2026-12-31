import { describe, expect, it } from "vitest";
import { appClient, appDoc, dueToday, listTotals, meBody } from "@/lib/app-api";
import type { Doc, Settings } from "@/lib/types";
import { sampleDoc } from "./fixtures";

const settings = (over: Partial<Settings> = {}): Settings => ({
  name: "Pintura Hernández", ownerName: "José Hernández", address: "", phone: "+13015550199", email: "jose@example.com", website: "",
  hasLogo: false, lang: "es", state: "MD", taxEnabled: false, taxRate: 0, dueDays: 15, reminderDays: 7, lateFee: { type: "none" },
  paymentMethods: { cash: { enabled: true } }, onboarded: true, country: "US", voiceOn: false, voiceGender: "female", voiceName: "", trade: "",
  legalEntity: null, hasEin: null, stripeAccountId: "", stripeReady: false, stripeDetailsSubmitted: false, markupPercent: 20, contingencyPercent: 5,
  achFeeBps: 0, achFeeCapCents: 0, cardFeeBps: 0, stripeAchEnabled: false,
  ...over,
});

const ctx = (over: Partial<Parameters<typeof meBody>[0]["ctx"]> = {}) => ({
  userId: "u-1", name: "José Hernández", email: "jose@example.com", isAdmin: false, role: "owner" as const,
  accountId: "a-1", accountName: "Pintura Hernández", plan: "trial" as const, status: "active" as const,
  trialEndsAt: "2026-12-30T00:00:00.000Z", tourDone: true,
  ...over,
});
const flags = { ai: true, voice: false, transcribe: true, email: true, sms: false, demo: false };
const NOW = Date.parse("2026-12-23T12:00:00Z");

describe("who am I (GET /api/me)", () => {
  it("names the plan in the account's language and counts the trial down", () => {
    const es = meBody({ ctx: ctx(), settings: settings(), usage: { documents: 3, ai: 12 }, counts: { clients: 4, prices: 9 }, whatsappLinked: true, flags, now: NOW });
    expect(es.user).toEqual({ id: "u-1", name: "José Hernández", email: "jose@example.com", isAdmin: false, role: "owner" });
    expect(es.account).toEqual({ id: "a-1", name: "Pintura Hernández", plan: "trial", planName: "Prueba gratis", status: "active", trialDaysLeft: 7 });
    expect(es.usage).toEqual({ documents: 3, ai: 12, documentsLimit: 150, aiLimit: 500 });
    expect(es.counts).toEqual({ clients: 4, prices: 9, whatsappLinked: true });
    expect(es.flags).toEqual(flags);
    expect(es.tourDone).toBe(true);
    const en = meBody({ ctx: ctx(), settings: settings({ lang: "en" }), usage: { documents: 0, ai: 0 }, counts: { clients: 0, prices: 0 }, whatsappLinked: false, flags, now: NOW });
    expect(en.account.planName).toBe("Free trial");
    expect(en.settings.lang).toBe("en");
  });

  it("shows no countdown off the trial, and null where the plan has no limit", () => {
    const paid = meBody({ ctx: ctx({ plan: "invoicing" }), settings: settings(), usage: { documents: 1, ai: 1 }, counts: { clients: 0, prices: 0 }, whatsappLinked: false, flags, now: NOW });
    expect(paid.account.trialDaysLeft).toBeNull();
    expect(paid.account.planName).toBe("Loro Invoicing");
    expect(paid.usage).toMatchObject({ documentsLimit: 500, aiLimit: 1500 });
    const comped = meBody({ ctx: ctx({ plan: "comped", role: "member", isAdmin: true, tourDone: false }), settings: settings(), usage: { documents: 1, ai: 1 }, counts: { clients: 0, prices: 0 }, whatsappLinked: false, flags, now: NOW });
    expect(comped.usage).toMatchObject({ documentsLimit: null, aiLimit: null });
    expect(comped.account.trialDaysLeft).toBeNull();
    expect(comped.user).toMatchObject({ role: "member", isAdmin: true });
    expect(comped.tourDone).toBe(false);
  });

  it("never counts a trial below zero, and never carries the session", () => {
    const over = meBody({ ctx: { ...ctx({ trialEndsAt: "2026-12-01T00:00:00.000Z" }), sessionId: "secret" } as ReturnType<typeof ctx>, settings: settings(), usage: { documents: 0, ai: 0 }, counts: { clients: 0, prices: 0 }, whatsappLinked: false, flags, now: NOW });
    expect(over.account.trialDaysLeft).toBe(0);
    expect(JSON.stringify(over)).not.toContain("secret");
  });
});

describe("the numbers above the list", () => {
  it("takes owed and overdue as of today, collected and accepted from the period", () => {
    const t = listTotals(
      { owed: { count: 2, cents: 150000 }, overdue: { count: 1, cents: 52500 }, drafts: 3 },
      { open: { count: 4, cents: 900000 } },
      { invoices: { collected: { count: 5, cents: 420000 } }, estimates: { accepted: { count: 1, cents: 250000 } } },
    );
    expect(t).toEqual({
      owed: { count: 2, cents: 150000 }, overdue: { count: 1, cents: 52500 }, collected: { count: 5, cents: 420000 },
      drafts: 3, estimatesOpen: { count: 4, cents: 900000 }, estimatesAccepted: { count: 1, cents: 250000 },
    });
  });
});

describe("a document for the app", () => {
  it("drops the account id and keeps everything else as it is", () => {
    const d = appDoc(sampleDoc({ viewCount: 3, lastViewedAt: "2026-10-02T10:00:00.000Z" }));
    expect("accountId" in d).toBe(false);
    expect(d).toMatchObject({ id: "00000000-0000-0000-0000-000000000001", number: "F-0001", kind: "invoice", status: "sent", totalCents: 270300, viewCount: 3 });
    expect(d.customer).toEqual({ name: "Juan Peña", company: "Peña & Hijos", email: "juan@example.com", phone: "+13015550100" });
    expect(d.items).toHaveLength(2);
    expect(d.items[0]).toEqual({ description: "Pintar cocina (paredes y techo), 2 manos — color «Agua»", quantity: 1, unitPriceCents: 220000, source: "said" });
    expect(d.lateFee).toEqual({ type: "flat", amountCents: 2500, graceDays: 5 });
    expect(d.paymentMethods).toEqual({ zelle: { enabled: true, handle: "301-555-0199" }, check: { enabled: true, payableTo: "Pintura Hernández LLC" } });
  });

  it("fills in what an old document never saved, so the app can always read it", () => {
    const old = sampleDoc({
      customer: { name: "Ana" } as Doc["customer"],
      business: { name: "Pintura" } as Doc["business"],
      items: [{ description: "Pintar", quantity: "2", unitPriceCents: 1000.4, source: "heard" }, { description: "Lijar", quantity: 1, unitPriceCents: 500, source: "suggested", basis: "Precio típico" }] as unknown as Doc["items"],
      lateFee: null as unknown as Doc["lateFee"],
      paymentMethods: { zelle: { enabled: true }, cash: { enabled: true } } as unknown as Doc["paymentMethods"],
      viewCount: undefined,
    });
    const d = appDoc(old);
    expect(d.customer).toEqual({ name: "Ana", company: "", email: "", phone: "" });
    expect(d.business).toEqual({ name: "Pintura", ownerName: "", address: "", phone: "", email: "", website: "" });
    expect(d.items).toEqual([
      { description: "Pintar", quantity: 2, unitPriceCents: 1000, source: "typed" },
      { description: "Lijar", quantity: 1, unitPriceCents: 500, source: "suggested", basis: "Precio típico" },
    ]);
    expect(d.lateFee).toEqual({ type: "none" });
    expect(d.paymentMethods).toEqual({ zelle: { enabled: true, handle: "" }, cash: { enabled: true } });
    expect(d.viewCount).toBe(0);
    expect(d.lastViewedAt).toBeNull();
  });

  it("always says where the work is done: the job address, or an empty string", () => {
    expect(appDoc(sampleDoc({ jobAddress: "4500 Georgia Avenue, Silver Spring" })).jobAddress).toBe("4500 Georgia Avenue, Silver Spring");
    expect(appDoc(sampleDoc()).jobAddress).toBe("");
    // A document read before the column existed has no such key: the app still gets a string.
    expect(appDoc(sampleDoc({ jobAddress: undefined as unknown as string })).jobAddress).toBe("");
  });
});

describe("what is owed today", () => {
  it("adds the late charge to an open invoice once the grace days are over", () => {
    expect(dueToday(sampleDoc(), "2026-10-10")).toEqual({ amountDueCents: 270300, lateFeeCents: 0 });
    expect(dueToday(sampleDoc(), "2026-10-22")).toEqual({ amountDueCents: 272800, lateFeeCents: 2500 });
  });

  it("owes nothing on a paid or voided invoice, or on any estimate", () => {
    expect(dueToday(sampleDoc({ status: "paid" }), "2026-12-01")).toEqual({ amountDueCents: 0, lateFeeCents: 0 });
    expect(dueToday(sampleDoc({ status: "void" }), "2026-12-01")).toEqual({ amountDueCents: 0, lateFeeCents: 0 });
    expect(dueToday(sampleDoc({ kind: "estimate" }), "2026-12-01")).toEqual({ amountDueCents: 0, lateFeeCents: 0 });
  });
});

describe("a client's card", () => {
  it("carries only what the list shows", () => {
    const c = appClient({ id: "c-1", name: "Ana López", company: "", email: "ana@example.com", phone: "+13015550100", projects: 1, documents: 2, owedCents: 5000, paidCents: 0, address: "1 Main St", notes: "Perro en el patio", createdAt: "2026-01-01T00:00:00Z", whatsappOk: true } as Parameters<typeof appClient>[0]);
    expect(c).toEqual({ id: "c-1", name: "Ana López", company: "", email: "ana@example.com", phone: "+13015550100", projects: 1, documents: 2, owedCents: 5000, paidCents: 0 });
  });
});
