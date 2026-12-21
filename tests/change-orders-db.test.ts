import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import postgres from "postgres";

// Change orders and payment-method fees against a real Postgres (TEST_DATABASE_URL; wiped): numbering,
// the status rules in storage, the customer's decision by token, billing with the next milestone,
// the void that detaches, and the fee a customer covered on an online payment.
const url = process.env.TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;

suite("change orders", () => {
  let store: typeof import("@/lib/store");
  let projects: typeof import("@/lib/projects-store");
  let cos: typeof import("@/lib/change-orders-store");
  let logic: typeof import("@/lib/projects");
  const db = url ? postgres(url, { max: 1, onnotice: () => {} }) : null!;
  let A = "";
  let B = "";

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    await db.unsafe(readFileSync("db/schema.sql", "utf8"));
    store = await import("@/lib/store");
    projects = await import("@/lib/projects-store");
    cos = await import("@/lib/change-orders-store");
    logic = await import("@/lib/projects");
  });
  beforeEach(async () => {
    await db`truncate change_orders, project_events, project_photos, checklist_items, milestones, projects, events, documents, customers, usage_events, sessions, memberships, users, accounts, stripe_events restart identity cascade`;
    await db`delete from settings`;
    A = await newAccount("Pintura Hernández");
    B = await newAccount("Techos López");
  });
  afterAll(async () => {
    await db.end();
    const { sql } = await import("@/lib/db");
    await sql().end();
  });

  async function newAccount(name: string): Promise<string> {
    const [a] = await db`insert into accounts (name) values (${name}) returning id`;
    await db`insert into settings (account_id, business_name, due_days) values (${a.id}, ${name}, 10)`;
    return String(a.id);
  }
  const plan = [
    { name: "Anticipo", sharePercent: 20, steps: [] },
    { name: "Trabajo", sharePercent: 50, steps: [] },
    { name: "Entrega", sharePercent: 30, steps: [] },
  ];
  async function project(acct = A) {
    const p = await projects.createProject(acct, {
      name: "Deck de Ana", description: "", lang: "es", customer: { name: "Ana López", company: "", email: "", phone: "" },
      totalCents: 1_000_000, estimateId: null, plan, planSource: "owner",
    });
    return (await projects.getProject(acct, p.id))!;
  }

  it("numbers them per project, keeps drafts off the customer's page, and only the owner's own project", async () => {
    const v = await project();
    const other = await project(B);
    const c1 = (await cos.createChangeOrder(A, v.project.id, { title: "Extender el deck 2 m", description: "", amountCents: 80_000 }))!;
    const c2 = (await cos.createChangeOrder(A, v.project.id, { title: "Ventanas eficientes", description: "Doble panel", amountCents: 132_000 }))!;
    const o1 = (await cos.createChangeOrder(B, other.project.id, { title: "Otra cosa", description: "", amountCents: 100 }))!;
    expect([c1.number, c2.number, o1.number]).toEqual([1, 2, 1]);
    expect(await cos.createChangeOrder(B, v.project.id, { title: "No", description: "", amountCents: 100 })).toBeNull();
    expect((await cos.listChangeOrders(v.project.id)).map((c) => c.status)).toEqual(["draft", "draft"]);
    const events = await projects.listProjectEvents(v.project.id);
    expect(events.map((e) => e.kind)).toContain("change_order_created");
    expect(events[0].detail).toBe("CO-2 · Ventanas eficientes");
  });

  it("a draft can be edited, sent or deleted; a sent one is decided by the customer once and never changes again", async () => {
    const v = await project();
    const c1 = (await cos.createChangeOrder(A, v.project.id, { title: "Extender el deck", description: "", amountCents: 80_000 }))!;
    const edited = await cos.updateChangeOrder(A, v.project.id, c1.id, { title: "Extender el deck 2 m", description: "más tablas", amountCents: 90_000 });
    expect(edited).toMatchObject({ title: "Extender el deck 2 m", amountCents: 90_000, status: "draft" });
    expect(await cos.updateChangeOrder(B, v.project.id, c1.id, { title: "x", description: "", amountCents: 1 })).toBeNull();
    // The customer can't decide a draft.
    expect(await cos.decideChangeOrderByToken(v.project.publicToken, c1.id, "approve", "Ana López")).toBeNull();
    const sent = (await cos.sendChangeOrder(A, v.project.id, c1.id))!;
    expect(sent.status).toBe("sent");
    expect(sent.sentAt).toBeTruthy();
    expect(await cos.sendChangeOrder(A, v.project.id, c1.id)).toBeNull();
    expect(await cos.updateChangeOrder(A, v.project.id, c1.id, { title: "y", description: "", amountCents: 1 })).toBeNull();
    expect(await cos.deleteChangeOrder(A, v.project.id, c1.id)).toBe(false);
    // Wrong token, then the real one.
    expect(await cos.decideChangeOrderByToken("abcdefghijklmnopqrstuvwx", c1.id, "approve", "Ana López")).toBeNull();
    const approved = (await cos.decideChangeOrderByToken(v.project.publicToken, c1.id, "approve", "Ana López"))!;
    expect(approved).toMatchObject({ status: "approved", decidedByName: "Ana López" });
    expect(approved.decidedAt).toBeTruthy();
    expect(await cos.decideChangeOrderByToken(v.project.publicToken, c1.id, "decline", "Otra")).toBeNull();
    expect(await cos.updateChangeOrder(A, v.project.id, c1.id, { title: "z", description: "", amountCents: 1 })).toBeNull();
    const [row] = await db`select title, amount_cents, decided_by_name from change_orders where id = ${c1.id}`;
    expect(row).toEqual({ title: "Extender el deck 2 m", amount_cents: "90000", decided_by_name: "Ana López" });
    const kinds = (await projects.listProjectEvents(v.project.id)).map((e) => e.kind);
    expect(kinds.slice(0, 3)).toEqual(["change_order_approved", "change_order_sent", "change_order_created"]);

    const c2 = (await cos.createChangeOrder(A, v.project.id, { title: "Quitar ventana", description: "", amountCents: -50_000 }))!;
    await cos.sendChangeOrder(A, v.project.id, c2.id);
    expect((await cos.decideChangeOrderByToken(v.project.publicToken, c2.id, "decline", "Ana López"))?.status).toBe("declined");
    const c3 = (await cos.createChangeOrder(A, v.project.id, { title: "Borrador", description: "", amountCents: 1 }))!;
    expect(await cos.deleteChangeOrder(A, v.project.id, c3.id)).toBe(true);

    // One total: the approved change joins it; the declined one doesn't.
    const money = logic.moneySummary((await projects.getProject(A, v.project.id))!.milestones, await cos.listChangeOrders(v.project.id));
    expect(money).toEqual({ initial: 1_000_000, changes: 90_000, total: 1_090_000, paid: 0, invoiced: 0, remaining: 1_090_000 });
  });

  it("approved changes are billed as lines on the next milestone invoice, follow its status, and come back if it's voided", async () => {
    const v = await project();
    const c1 = (await cos.createChangeOrder(A, v.project.id, { title: "Extender el deck 2 m", description: "", amountCents: 80_000 }))!;
    await cos.sendChangeOrder(A, v.project.id, c1.id);
    await cos.decideChangeOrderByToken(v.project.publicToken, c1.id, "approve", "Ana López");
    const settings = await store.getSettings(A);
    const doc = (await projects.invoiceMilestone(A, v, v.milestones[0].id, settings, "2026-12-10"))!;
    expect(doc.items.map((i) => [i.description, i.unitPriceCents])).toEqual([["Deck de Ana — hito 1: Anticipo", 200_000], ["Orden de cambio CO-1: Extender el deck 2 m", 80_000]]);
    expect(doc.totalCents).toBe(280_000);
    let list = await cos.listChangeOrders(v.project.id);
    expect(list[0].invoiceId).toBe(doc.id);
    let view = (await projects.getProject(A, v.project.id))!;
    expect(logic.moneySummary(view.milestones, list)).toEqual({ initial: 1_000_000, changes: 80_000, total: 1_080_000, paid: 0, invoiced: 280_000, remaining: 800_000 });

    await store.setStatus(A, doc.id, "paid");
    view = (await projects.getProject(A, v.project.id))!;
    expect(logic.moneySummary(view.milestones, list).paid).toBe(280_000);

    // Voided: the milestone is pending again and the change waits for the next invoice.
    await store.setStatus(A, doc.id, "void");
    list = await cos.listChangeOrders(v.project.id);
    expect(list[0]).toMatchObject({ status: "approved", invoiceId: null });
    view = (await projects.getProject(A, v.project.id))!;
    expect(logic.moneySummary(view.milestones, list)).toMatchObject({ paid: 0, invoiced: 0, remaining: 1_080_000 });

    // A credit that fits is billed with the addition; one that would make the invoice negative waits for the next milestone.
    const c2 = (await cos.createChangeOrder(A, v.project.id, { title: "Quitar ventana", description: "", amountCents: -250_000 }))!;
    await cos.sendChangeOrder(A, v.project.id, c2.id);
    await cos.decideChangeOrderByToken(v.project.publicToken, c2.id, "approve", "Ana López");
    const c3 = (await cos.createChangeOrder(A, v.project.id, { title: "Descuento grande", description: "", amountCents: -400_000 }))!;
    await cos.sendChangeOrder(A, v.project.id, c3.id);
    await cos.decideChangeOrderByToken(v.project.publicToken, c3.id, "approve", "Ana López");
    const again = (await projects.invoiceMilestone(A, view, v.milestones[0].id, settings, "2026-12-10"))!;
    // 200,000 + 80,000 − 250,000 is still 30,000; − 400,000 more would be negative, so that credit waits.
    expect(again.items.map((i) => i.unitPriceCents)).toEqual([200_000, 80_000, -250_000]);
    expect(again.totalCents).toBe(30_000);
    view = (await projects.getProject(A, v.project.id))!;
    const second = (await projects.invoiceMilestone(A, view, v.milestones[1].id, settings, "2026-12-10"))!;
    expect(second.items.map((i) => i.unitPriceCents)).toEqual([500_000, -400_000]);
    expect(second.totalCents).toBe(100_000);
    list = await cos.listChangeOrders(v.project.id);
    expect(list.map((c) => c.invoiceId)).toEqual([again.id, again.id, second.id]);
  });

  it("payment-method fees are the owner's settings; the fee a customer covered is kept off the invoice's paid amount", async () => {
    let s = await store.getSettings(A);
    expect([s.achFeeBps, s.achFeeCapCents, s.cardFeeBps, s.stripeAchEnabled]).toEqual([100, 1000, 285, false]);
    await store.setPaymentFees(A, { ach: { bps: 50, capCents: 500 }, card: { bps: 0, capCents: 0 } });
    await store.setStripeStatus(A, { chargesEnabled: true, detailsSubmitted: true, achEnabled: true });
    s = await store.getSettings(A);
    expect([s.achFeeBps, s.achFeeCapCents, s.cardFeeBps, s.stripeAchEnabled]).toEqual([50, 500, 0, true]);
    await store.setStripeStatus(A, { chargesEnabled: true, detailsSubmitted: true });
    expect((await store.getSettings(A)).stripeAchEnabled).toBe(true);
    expect((await store.getSettings(B)).achFeeBps).toBe(100);

    const v = await project();
    const doc = (await projects.invoiceMilestone(A, v, v.milestones[0].id, s, "2026-12-10"))!;
    await store.rememberCheckout(doc.id, "cs_1", "card", 5700);
    const paid = (await store.markPaidOnline({ docId: doc.id, accountId: A, sessionId: "cs_1", paymentIntent: "pi_1", amountCents: 205_700, feeCents: 2000 }))!;
    expect(paid).toMatchObject({ status: "paid", paidVia: "online", paidAmountCents: 200_000, payMethod: "card", payMethodFeeCents: 5700 });
  });
});
