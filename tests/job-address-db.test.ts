import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import postgres from "postgres";
import { templatePlan } from "@/lib/projects";

// The job address (where the work is done) against a real Postgres (TEST_DATABASE_URL; wiped),
// through the real routes: saving, editing with and without the key, converting an estimate, and
// projects. Only the sign-in is stood in for: every route here asks "who is this?" first.
const url = process.env.TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;

const who = vi.hoisted(() => ({ ctx: null as Record<string, unknown> | null }));
vi.mock("@/lib/session", async (original) => ({
  ...(await original<typeof import("@/lib/session")>()),
  routeCtx: async () => who.ctx ?? Response.json({ error: "signed_out" }, { status: 401 }),
}));

suite("the job address", () => {
  let store: typeof import("@/lib/store");
  let projects: typeof import("@/lib/projects-store");
  const db = url ? postgres(url, { max: 1, onnotice: () => {} }) : null!;
  let A = "";
  let B = "";
  const LONG = "12345 Old Georgetown Road, Apartment 1204, North Bethesda, MD 20852";

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    await db.unsafe(readFileSync("db/schema.sql", "utf8"));
    store = await import("@/lib/store");
    projects = await import("@/lib/projects-store");
  });
  beforeEach(async () => {
    await db`truncate project_events, project_photos, checklist_items, milestones, projects, work_in_progress, activity_events, ai_events, events, documents, customers, usage_events, sessions, memberships, users, accounts restart identity cascade`;
    await db`delete from settings`;
    A = await business("Pintura Hernández", "jose@example.com");
    B = (await account("Techos López", "ana@example.com")).accountId;
  });
  afterAll(async () => {
    await db.end();
    const { sql } = await import("@/lib/db");
    await sql().end();
  });

  async function account(name: string, email: string) {
    const [a] = await db`insert into accounts (name, plan) values (${name}, 'comped') returning id`;
    await db`insert into settings (account_id, business_name, due_days, reminder_days, payment_methods) values (${a.id}, ${name}, 10, 7, ${db.json({ cash: { enabled: true } })})`;
    const [u] = await db`insert into users (email, name, password_hash) values (${email}, ${name}, 'x') returning id`;
    await db`insert into memberships (account_id, user_id, role) values (${a.id}, ${u.id}, 'owner')`;
    return { accountId: String(a.id), userId: String(u.id) };
  }
  /** Makes the business and signs its owner in for the routes. */
  async function business(name: string, email: string): Promise<string> {
    const { accountId, userId } = await account(name, email);
    signIn(accountId, userId);
    return accountId;
  }
  function signIn(accountId: string, userId: string) {
    who.ctx = { sessionId: "s", userId, email: "x@example.com", name: "José", isAdmin: false, accountId, accountName: "x", role: "owner", plan: "comped", status: "active", trialEndsAt: "2030-01-01T00:00:00.000Z", tourDone: true, whatsappWanted: false };
  }

  /** The whole document as the website and the apps send it; `over` adds or replaces keys. */
  const body = (over: Record<string, unknown> = {}) => ({
    kind: "invoice", lang: "es",
    customer: { name: "María López", company: "", email: "maria@example.com", phone: "7035550123" },
    business: { name: "Pintura Hernández", ownerName: "José", address: "", phone: "3015550199", email: "jose@example.com", website: "" },
    items: [{ description: "Pintar cocina", quantity: 1, unitPriceCents: 135000, source: "said" }],
    state: "MD", taxEnabled: false, taxRate: 0, dueDays: 15, reminderDays: 7, lateFee: { type: "none" },
    paymentMethods: { cash: { enabled: true } }, notes: "", transcript: "",
    ...over,
  });
  const json = (method: string, data: unknown) => new Request("http://loro.test/api", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
  const at = (id: string) => ({ params: Promise.resolve({ id }) });
  async function save(data: unknown): Promise<string> {
    const { POST } = await import("@/app/api/documents/route");
    const res = await POST(json("POST", data));
    expect(res.status).toBe(200);
    return ((await res.json()) as { id: string }).id;
  }
  async function edit(id: string, data: unknown): Promise<number> {
    const { PUT } = await import("@/app/api/documents/[id]/route");
    return (await PUT(json("PUT", data), at(id))).status;
  }
  const addressOf = async (id: string) => (await store.getDocument(A, id))!.jobAddress;

  it("is saved with a new document as one clean line, and is empty when the request has none", async () => {
    const id = await save(body({ jobAddress: `  12345 Old Georgetown Road,\n Apartment 1204,\tNorth  Bethesda, MD 20852  ` }));
    expect(await addressOf(id)).toBe(LONG);
    const [row] = await db`select job_address from documents where id = ${id}`;
    expect(row.job_address).toBe(LONG);
    expect(await addressOf(await save(body()))).toBe("");
    expect(await addressOf(await save(body({ jobAddress: null })))).toBe("");
    // Longer than the column allows: cut, never a failed save.
    expect((await addressOf(await save(body({ jobAddress: "a".repeat(500) })))).length).toBe(300);
  });

  it("PUT without the key keeps the address (an older app's whole-document save), and \"\" clears it", async () => {
    const id = await save(body({ jobAddress: LONG }));
    // The iPhone and Android builds already out send everything but this key, with their own changes.
    expect(await edit(id, body({ notes: "Garantía de 1 año", items: [{ description: "Pintar cocina y sala", quantity: 1, unitPriceCents: 180000, source: "typed" }] }))).toBe(200);
    let doc = (await store.getDocument(A, id))!;
    expect(doc).toMatchObject({ jobAddress: LONG, notes: "Garantía de 1 año", totalCents: 180000 });
    // Not text counts as not sent.
    expect(await edit(id, body({ jobAddress: null }))).toBe(200);
    expect(await addressOf(id)).toBe(LONG);
    // A new one replaces it, cleaned the same way.
    expect(await edit(id, body({ jobAddress: " 4500 Georgia Avenue,\nWashington " }))).toBe(200);
    expect(await addressOf(id)).toBe("4500 Georgia Avenue, Washington");
    // Sent documents are edited the same way: kept without the key.
    await store.markSent(id);
    expect(await edit(id, body())).toBe(200);
    doc = (await store.getDocument(A, id))!;
    expect(doc).toMatchObject({ status: "sent", jobAddress: "4500 Georgia Avenue, Washington" });
    // An empty string is the owner taking it off.
    expect(await edit(id, body({ jobAddress: "" }))).toBe(200);
    expect(await addressOf(id)).toBe("");
    // The storage function itself: left out keeps, as the WhatsApp conversation relies on.
    await edit(id, body({ jobAddress: LONG }));
    const { validateDraft } = await import("@/lib/validate");
    const checked = validateDraft(body());
    if (!checked.ok) throw new Error(checked.errors.join("; "));
    expect(await store.updateDocument(A, id, checked.value, "2026-12-30")).toBe(true);
    expect(await addressOf(id)).toBe(LONG);
  });

  it("goes with an estimate when it becomes an invoice", async () => {
    const est = await save(body({ kind: "estimate", reminderDays: 0, jobAddress: LONG }));
    const { POST } = await import("@/app/api/documents/[id]/convert/route");
    const res = await POST(new Request("http://loro.test/api", { method: "POST" }), at(est));
    expect(res.status).toBe(200);
    const inv = (await store.getDocument(A, ((await res.json()) as { id: string }).id))!;
    expect(inv).toMatchObject({ kind: "invoice", number: "F-0001", jobAddress: LONG });
    expect(inv.customer.name).toBe("María López");
    // One with no address converts to one with no address.
    const bare = await save(body({ kind: "estimate", reminderDays: 0 }));
    const res2 = await POST(new Request("http://loro.test/api", { method: "POST" }), at(bare));
    expect((await store.getDocument(A, ((await res2.json()) as { id: string }).id))!.jobAddress).toBe("");
  });

  it("a project takes its estimate's address, keeps its own when given, and its milestone invoices carry it", async () => {
    const est = await save(body({ kind: "estimate", reminderDays: 0, jobAddress: LONG }));
    const { POST } = await import("@/app/api/projects/route");
    const project = (over: Record<string, unknown> = {}) => ({
      name: "Cocina de María", description: "", lang: "es", customer: { name: "María López", company: "", email: "", phone: "" },
      totalCents: 1_000_000, plan: templatePlan("es"), planSource: "template", ...over,
    });
    const make = async (data: unknown) => ((await (await POST(json("POST", data))).json()) as { id: string }).id;
    const fromEstimate = await make(project({ estimateId: est }));
    expect((await projects.getProject(A, fromEstimate))!.project.address).toBe(LONG);
    const own = await make(project({ estimateId: est, address: "  77 Elm Road,\nRockville " }));
    expect((await projects.getProject(A, own))!.project.address).toBe("77 Elm Road, Rockville");
    const none = await make(project());
    expect((await projects.getProject(A, none))!.project.address).toBe("");

    // The owner changes it on the project's page.
    const { PATCH } = await import("@/app/api/projects/[id]/route");
    const patched = await PATCH(json("PATCH", { address: " 812 Cedar Lane,\n Rockville, MD " }), at(none));
    expect(patched.status).toBe(200);
    expect(await patched.json()).toEqual({ address: "812 Cedar Lane, Rockville, MD" });
    expect((await PATCH(json("PATCH", {}), at(none))).status).toBe(400);
    expect((await PATCH(json("PATCH", { address: 5 }), at(none))).status).toBe(400);
    expect((await PATCH(json("PATCH", { address: "x" }), at("00000000-0000-0000-0000-000000000000"))).status).toBe(404);
    // Another business can't touch it.
    const [other] = await db`select m.user_id from memberships m where m.account_id = ${B}`;
    signIn(B, String(other.user_id));
    expect((await PATCH(json("PATCH", { address: "robado" }), at(none))).status).toBe(404);
    const [mine] = await db`select m.user_id from memberships m where m.account_id = ${A}`;
    signIn(A, String(mine.user_id));
    expect((await projects.getProject(A, none))!.project.address).toBe("812 Cedar Lane, Rockville, MD");

    // The deposit's invoice says where the work is; clearing the address clears it for the next one.
    const settings = await store.getSettings(A);
    let view = (await projects.getProject(A, none))!;
    const deposit = view.milestones[0];
    for (const i of view.items.filter((x) => x.milestoneId === deposit.id)) await projects.setItemDone(A, none, i.id, true);
    view = (await projects.getProject(A, none))!;
    const invoice = (await projects.invoiceMilestone(A, view, deposit.id, settings, "2026-12-30"))!;
    expect((await store.getDocument(A, invoice.id))!.jobAddress).toBe("812 Cedar Lane, Rockville, MD");
    expect((await PATCH(json("PATCH", { address: "" }), at(none))).status).toBe(200);
    expect((await projects.getProject(A, none))!.project.address).toBe("");
    // The invoice already made keeps what it was made with.
    expect((await store.getDocument(A, invoice.id))!.jobAddress).toBe("812 Cedar Lane, Rockville, MD");
  });

  it("a client's own saved address comes with the name search, to be offered as the job address", async () => {
    await save(body());
    await db`update customers set address = '2305 Elm Street, Hyattsville, MD' where account_id = ${A}`;
    const found = await store.findCustomers(A, "maría");
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ name: "María López", address: "2305 Elm Street, Hyattsville, MD" });
    expect(await store.findCustomers(B, "maría")).toEqual([]);
  });

  it("the database itself refuses more than 300 characters", async () => {
    const id = await save(body());
    await expect(db`update documents set job_address = ${"a".repeat(301)} where id = ${id}`).rejects.toThrow();
    await expect(db`update projects set address = ${"a".repeat(301)}`).resolves.toBeDefined();
  });
});
