import { readFileSync } from "node:fs";
import { createServer, type Http2Server } from "node:http2";
import { createServer as httpServer, type Server } from "node:http";
import { createHmac, generateKeyPairSync } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import postgres from "postgres";

// Against a real Postgres (TEST_DATABASE_URL; wiped): the client opening their page, Resend's reports,
// notifications to the business's iPhones (a stand-in Apple) and WhatsApp (a stand-in Telnyx), and
// work in progress.
const url = process.env.TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;

suite("tracking and notifications", () => {
  const db = url ? postgres(url, { max: 1, onnotice: () => {} }) : null!;
  let store: typeof import("@/lib/store");
  let notify: typeof import("@/lib/notify");
  let wip: typeof import("@/lib/wip");
  let A = "";
  let U = "";
  let DOC = "";
  const TOKEN = "tok_abcdefghijklmnopqrstuv";
  let apple: Http2Server;
  let telnyx: Server;
  const pushes: { path: string; auth: string; topic: string; body: unknown }[] = [];
  const whatsapps: unknown[] = [];
  const DEAD = "d".repeat(64);

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    for (const k of ["RESEND_API_KEY", "EMAIL_FROM", "TWILIO_ACCOUNT_SID"]) delete process.env[k];
    apple = createServer((req, res) => {
      let b = "";
      req.on("data", (c) => (b += c));
      req.on("end", () => {
        pushes.push({ path: String(req.headers[":path"]), auth: String(req.headers.authorization), topic: String(req.headers["apns-topic"]), body: JSON.parse(b) });
        if (String(req.headers[":path"]).endsWith(DEAD)) { res.writeHead(410); res.end(JSON.stringify({ reason: "Unregistered" })); return; }
        res.writeHead(200);
        res.end();
      });
    });
    await new Promise<void>((r) => apple.listen(0, r));
    telnyx = httpServer((req, res) => {
      let b = "";
      req.on("data", (c) => (b += c));
      req.on("end", () => { whatsapps.push(JSON.parse(b)); res.writeHead(200, { "Content-Type": "application/json" }); res.end('{"data":{"id":"m1"}}'); });
    });
    await new Promise<void>((r) => telnyx.listen(0, r));
    const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
    Object.assign(process.env, {
      APNS_KEY_P8: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
      APNS_KEY_ID: "ABC123DEFG",
      APNS_TEAM_ID: "TEAM123456",
      APNS_HOST: `http://localhost:${(apple.address() as { port: number }).port}`,
      TELNYX_API_KEY: "KEYtest",
      TELNYX_PUBLIC_KEY: Buffer.alloc(32).toString("base64"),
      TELNYX_WHATSAPP_NUMBER: "+16505550100",
      TELNYX_API_BASE: `http://localhost:${(telnyx.address() as { port: number }).port}`,
      APP_URL: "https://loro.test",
    });
    await db.unsafe(readFileSync("db/schema.sql", "utf8"));
    store = await import("@/lib/store");
    notify = await import("@/lib/notify");
    wip = await import("@/lib/wip");
  });
  beforeEach(async () => {
    pushes.length = 0;
    whatsapps.length = 0;
    await db`truncate business_help_requests, push_devices, work_in_progress, whatsapp_links, whatsapp_inbound, events, documents, customers, sessions, memberships, users, accounts restart identity cascade`;
    await db`delete from settings`;
    const [a] = await db`insert into accounts (name, plan) values ('Pintura Hernández', 'crm') returning id`;
    const [u] = await db`insert into users (email, name, password_hash) values ('jose@example.com', 'José', 'x') returning id`;
    await db`insert into memberships (account_id, user_id, role) values (${a.id}, ${u.id}, 'owner')`;
    await db`insert into settings (account_id, business_name, lang, onboarded) values (${a.id}, 'Pintura Hernández', 'es', true)`;
    const [d] = await db`insert into documents (account_id, kind, number, status, customer, business, items, subtotal_cents, tax_cents, total_cents, issue_date, due_date, public_token)
      values (${a.id}, 'invoice', 'F-0007', 'sent', ${db.json({ name: "Juan Pérez" })}, ${db.json({ name: "Pintura Hernández" })}, ${db.json([])}, 220000, 0, 220000, '2026-12-20', '2027-01-05', ${TOKEN}) returning id`;
    A = String(a.id);
    U = String(u.id);
    DOC = String(d.id);
  });
  afterAll(async () => {
    apple?.close();
    telnyx?.close();
    await db.end();
    const { sql } = await import("@/lib/db");
    await sql().end();
  });

  it("counts a visit to the client's page once per half hour, never a draft's", async () => {
    expect(await store.recordView(TOKEN)).toEqual({ id: DOC, newVisit: true });
    expect(await store.recordView(TOKEN)).toEqual({ id: DOC, newVisit: false });
    let [r] = await db`select view_count, viewed_at, last_viewed_at from documents where id = ${DOC}`;
    expect(r.view_count).toBe(1);
    await db`update documents set last_viewed_at = now() - interval '31 minutes' where id = ${DOC}`;
    expect((await store.recordView(TOKEN))?.newVisit).toBe(true);
    [r] = await db`select view_count from documents where id = ${DOC}`;
    expect(r.view_count).toBe(2);
    expect((await db`select kind from events where document_id = ${DOC}`).map((e) => e.kind)).toEqual(["viewed", "viewed"]);
    expect((await store.getDocument(A, DOC))?.viewCount).toBe(2);
    await db`update documents set status = 'draft' where id = ${DOC}`;
    expect(await store.recordView(TOKEN)).toBeNull();
  });

  it("tells his iPhones, drops a dead phone, and WhatsApps him only inside the 24 hours", async () => {
    const live = "a".repeat(64);
    await db`insert into push_devices (token, user_id, account_id) values (${live}, ${U}, ${A}), (${DEAD}, ${U}, ${A})`;
    await db`insert into whatsapp_links (user_id, account_id, phone, verified_at, last_inbound_at) values (${U}, ${A}, '+17035550111', now(), now() - interval '2 days')`;
    await store.recordView(TOKEN);
    expect(pushes.map((p) => p.path).sort()).toEqual([`/3/device/${live}`, `/3/device/${DEAD}`].sort());
    expect(pushes[0]).toMatchObject({ topic: "com.loroai.app", body: { aps: { alert: { title: "👀 Juan Pérez abrió la factura F-0007" } }, url: `/documents/${DOC}` } });
    expect(pushes[0].auth).toMatch(/^bearer [\w-]+\.[\w-]+\.[\w-]+$/);
    expect((await db`select token from push_devices`).map((r) => r.token)).toEqual([live]);
    // He last wrote to Loro two days ago: WhatsApp would need a template, so no message.
    expect(whatsapps).toEqual([]);
    await db`update whatsapp_links set last_inbound_at = now() - interval '1 hour'`;
    await db`update documents set last_viewed_at = now() - interval '1 hour'`;
    await store.recordView(TOKEN);
    expect(whatsapps).toHaveLength(1);
    expect(whatsapps[0]).toMatchObject({ to: "+17035550111", whatsapp_message: { type: "text" } });
    expect(JSON.stringify(whatsapps[0])).toContain(`https://loro.test/documents/${DOC}`);
    // A send is a phone notification, not a WhatsApp.
    whatsapps.length = 0;
    await store.recordEvent(DOC, "sent_email", "juan@example.com", "em_1");
    expect(whatsapps).toEqual([]);
    expect(pushes.at(-1)).toMatchObject({ body: { aps: { alert: { title: "La factura F-0007 enviada" } } } });
  });

  it("stops after the third visit", async () => {
    await db`insert into push_devices (token, user_id, account_id) values (${"b".repeat(64)}, ${U}, ${A})`;
    await db`update documents set view_count = 3 where id = ${DOC}`;
    await db`update documents set last_viewed_at = now() - interval '2 hours' where id = ${DOC}`;
    await store.recordView(TOKEN);
    expect(pushes).toEqual([]);
  });

  it("writes Resend's reports to the right document, an open only once", async () => {
    process.env.RESEND_WEBHOOK_SECRET = `whsec_${Buffer.from("another-secret-for-the-test!").toString("base64")}`;
    const { POST } = await import("@/app/api/email/webhook/route");
    await store.recordEvent(DOC, "sent_email", "juan@example.com", "em_9");
    const post = (id: string, json: unknown) => {
      const body = JSON.stringify(json);
      const ts = String(Math.floor(Date.now() / 1000));
      const sig = createHmac("sha256", Buffer.from(process.env.RESEND_WEBHOOK_SECRET!.slice(6), "base64")).update(`${id}.${ts}.${body}`).digest("base64");
      return POST(new Request("http://x/api/email/webhook", { method: "POST", body, headers: { "svix-id": id, "svix-timestamp": ts, "svix-signature": `v1,${sig}` } }));
    };
    const opened = { type: "email.opened", data: { email_id: "em_9", to: ["juan@example.com"] } };
    expect((await post("e1", opened)).status).toBe(200);
    expect((await post("e2", opened)).status).toBe(200);
    expect((await post("e2", opened)).status).toBe(200);
    await post("e3", { type: "email.bounced", data: { email_id: "em_9", to: ["juan@example.com"], bounce: { type: "Permanent", message: "No such user" } } });
    const kinds = (await db`select kind, detail from events where document_id = ${DOC} order by id`).map((e) => `${e.kind}:${e.detail}`);
    expect(kinds).toEqual(["sent_email:juan@example.com", "email_opened:juan@example.com", "email_bounced:juan@example.com (Permanent: No such user)"]);
    const forged = await POST(new Request("http://x/api/email/webhook", { method: "POST", body: JSON.stringify(opened), headers: { "svix-id": "z", "svix-timestamp": String(Math.floor(Date.now() / 1000)), "svix-signature": "v1,AAAA" } }));
    expect(forged.status).toBe(403);
  });

  it("a help request is saved once while open, and Loro's admins get it on their iPhones", async () => {
    const help = await import("@/lib/business-help");
    const [adm] = await db`insert into users (email, name, password_hash, is_admin) values ('admin@loro.test', 'Admin', 'x', true) returning id`;
    await db`insert into push_devices (token, user_id, account_id) values (${"c".repeat(64)}, ${adm.id}, ${A})`;
    await db`update settings set phone = '+12405550142', legal_entity = 'none', has_ein = false where account_id = ${A}`;
    expect(await help.requestHelp(A, U, "website")).toBe(true);
    expect(await help.requestHelp(A, U, "website")).toBe(false);
    expect(await help.requestHelp(A, U, "ein")).toBe(true);
    const list = await help.listHelpRequests();
    expect(list.map((r) => r.wants).sort()).toEqual(["ein", "website"]);
    expect(help.helpSummary(list.find((r) => r.wants === "website")!)).toContain("Página web ($300)");
    expect(pushes.filter((p) => p.path.endsWith("c".repeat(64)))).toHaveLength(2);
    expect(pushes[0]).toMatchObject({ body: { aps: { alert: { title: "🧰 Pintura Hernández pide ayuda" } }, url: "/admin/help" } });
    // Handled: a new request can be made again later.
    await help.markHelpHandled(list[0].id, true);
    expect(await help.requestHelp(A, U, list[0].wants)).toBe(true);
  });

  it("keeps one unfinished piece of work per person, and forgets it", async () => {
    expect(await wip.getWip(U, A)).toBeNull();
    await wip.saveWip(U, A, { label: "Factura para Juan · $2,200.00", data: { v: 1, transcript: "factura para juan" } });
    await wip.saveWip(U, A, { label: "Factura para Juan · $2,400.00", data: { v: 1, transcript: "factura para juan 2400" } });
    expect(await wip.getWip(U, A)).toMatchObject({ label: "Factura para Juan · $2,400.00", data: { transcript: "factura para juan 2400" } });
    await wip.clearWip(U);
    expect(await wip.getWip(U, A)).toBeNull();
    void notify;
  });
});
