import { randomBytes, sign } from "node:crypto";
import { testPrivateKey as KEY } from "./telnyx-test-key";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { db, resetDb, signIn } from "./helpers";

// WhatsApp end to end, with Telnyx and OpenAI replaced by e2e/fake-services.mjs: link a number from
// Settings, send Loro a voice note, get the draft back, send it, and the client's WhatsApp path.
const FAKE = "http://127.0.0.1:3199";
const HOOK = "http://127.0.0.1:3100/api/whatsapp/webhook";
const ME = "+17035550111";
const JUAN = "+13015550100";


/** A WhatsApp message to Loro's number, signed the way Telnyx signs it. */
async function inbound(request: APIRequestContext, from: string, body: Record<string, unknown>, opts: { badSignature?: boolean } = {}) {
  const raw = JSON.stringify({
    data: { id: `ev_${randomBytes(8).toString("hex")}`, event_type: "message.received", record_type: "event",
      payload: { direction: "inbound", type: "WHATSAPP", from: { phone_number: from }, to: [{ phone_number: "+14155238886" }], body } },
  });
  const ts = String(Math.floor(Date.now() / 1000));
  const sig = sign(null, Buffer.from(`${ts}|${opts.badSignature ? raw + " " : raw}`), KEY).toString("base64");
  return request.post(HOOK, { data: raw, headers: { "Content-Type": "application/json", "telnyx-signature-ed25519": sig, "telnyx-timestamp": ts } });
}
const text = (t: string) => ({ type: "text", text: { body: t } });

type Call = { url: string; body: string };
type Sent = { to: string; body: string; doc?: string; template?: { name: string; params: string[] } };
const sentTo = async (request: APIRequestContext, to: string): Promise<Sent[]> => {
  const calls = (await (await request.get(`${FAKE}/_calls`)).json()) as Call[];
  return calls
    .filter((c) => c.url === "/v2/messages/whatsapp")
    .map((c) => JSON.parse(c.body) as { to: string; whatsapp_message: { type: string; text?: { body: string }; document?: { link: string }; template?: { name: string; components: { parameters: { text: string }[] }[] } } })
    .filter((m) => m.to === to)
    .map((m) => ({
      to: m.to,
      body: m.whatsapp_message.text?.body ?? "",
      doc: m.whatsapp_message.document?.link,
      template: m.whatsapp_message.template ? { name: m.whatsapp_message.template.name, params: m.whatsapp_message.template.components[0].parameters.map((p) => p.text) } : undefined,
    }));
};
/** Waits for the next reply Loro sends to this number (the work runs after Twilio gets its answer). */
async function nextReply(request: APIRequestContext, to: string, before: number, match: RegExp): Promise<Sent> {
  let found: Sent | undefined;
  await expect.poll(async () => {
    found = (await sentTo(request, to)).slice(before).find((p) => match.test(p.body));
    return Boolean(found);
  }, { timeout: 20_000, message: `no reply matching ${match}` }).toBe(true);
  return found!;
}

test.describe.configure({ mode: "serial" });

// Other suites re-apply the schema, whose older usage check doesn't know these kinds.
test.afterAll(async () => {
  const sql = db();
  await sql`delete from usage_events where kind in ('whatsapp','transcribe_seconds')`;
  await sql.end();
});

test("link a WhatsApp, make an invoice by voice note, and send it", async ({ page, request }) => {
  await resetDb({ settings: { business_name: "Pintura Hernández" } });
  const sql = db();
  const [{ id: acct }] = await sql`select id from accounts`;
  await sql`update settings set payment_methods = ${sql.json({ zelle: { enabled: true, handle: "703-555-0199" } })} where account_id = ${acct}`;
  await sql`insert into customers (account_id, name, phone) values (${acct}, 'Juan', ${JUAN})`;
  await sql.end();
  await signIn(page);

  // A forged message is refused.
  expect((await inbound(request, ME, text("hola"), { badSignature: true })).status()).toBe(403);
  // An unknown number learns nothing about any business.
  let before = (await sentTo(request, ME)).length;
  expect((await inbound(request, ME, text("hola"))).status()).toBe(200);
  const unknown = await nextReply(request, ME, before, /no está conectado/);
  expect(unknown.body).not.toContain("Pintura");

  // Settings → WhatsApp → Connect: a code and a link to Loro's number.
  await page.goto("/settings");
  await page.getByTestId("whatsapp-connect").click();
  const code = (await page.getByTestId("whatsapp-code").textContent())!.trim();
  expect(code).toMatch(/^LORO-/);
  await expect(page.getByRole("link", { name: "Abrir WhatsApp" })).toHaveAttribute("href", `https://wa.me/14155238886?text=${encodeURIComponent(code)}`);
  before = (await sentTo(request, ME)).length;
  await inbound(request, ME, text(code));
  await expect(page.getByTestId("whatsapp-linked")).toContainText("(703) 555-0111", { timeout: 15_000 });
  await nextReply(request, ME, before, /Listo, José/);

  // A voice note → "I heard…" → the draft with its PDF and the three choices.
  before = (await sentTo(request, ME)).length;
  await inbound(request, ME, { type: "audio", audio: { url: `${FAKE}/media/voice.ogg`, mime_type: "audio/ogg; codecs=opus", id: "wamid.1" } });
  await nextReply(request, ME, before, /Escuché: "Factura para Juan, pintar la cocina 2200"/);
  const draft = await nextReply(request, ME, before, /Factura F-0001 — Juan/);
  expect(draft.body).toContain("1. Enviar al cliente");
  // The PDF follows the summary.
  const pdf = (await sentTo(request, ME)).slice(before).find((m) => m.doc);
  expect(pdf?.doc).toMatch(/\/api\/whatsapp\/pdf\/[\w-]+\.[\w-]+$/);
  // The draft's PDF really opens (a draft isn't public, so this is a signed link of its own).
  const file = await request.get(pdf!.doc!);
  expect(file.status()).toBe(200);
  expect(file.headers()["content-type"]).toBe("application/pdf");
  expect((await file.body()).subarray(0, 4).toString()).toBe("%PDF");
  expect((await request.get(pdf!.doc!.replace(/\.[\w-]+$/, ".forged"))).status()).toBe(404);
  // He talked, so Loro talks back: a voice note in Loro's voice, from a signed link Telnyx can fetch.
  let voice = "";
  await expect.poll(async () => {
    const calls = (await (await request.get(`${FAKE}/_calls`)).json()) as Call[];
    voice = calls.filter((c) => c.url === "/v2/messages/whatsapp").map((c) => JSON.parse(c.body) as { to: string; whatsapp_message: { type: string; audio?: { link: string } } })
      .filter((m) => m.to === ME && m.whatsapp_message.type === "audio").map((m) => m.whatsapp_message.audio!.link).at(-1) ?? "";
    return voice;
  }, { timeout: 15_000 }).toMatch(/\/api\/whatsapp\/say\/[\w-]+\.[\w-]+$/);
  const audio = await request.get(voice);
  expect(audio.status()).toBe(200);
  expect(audio.headers()["content-type"]).toBe("audio/ogg");
  const calls2 = (await (await request.get(`${FAKE}/_calls`)).json()) as Call[];
  const said = JSON.parse(calls2.filter((c) => c.url === "/v1/audio/speech").at(-1)!.body) as { voice: string; input: string; response_format: string; instructions: string };
  expect(said.input).toContain("Hice la factura F-0001 para Juan");
  expect(said.voice).toBe("cedar");
  expect(said.response_format).toBe("opus");
  expect(said.instructions).toContain("Estados Unidos");
  // A changed link says nothing.
  expect((await request.get(voice.replace(/\.[\w-]+$/, ".forged"))).status()).toBe(404);
  const s2 = db();
  expect((await s2`select count(*)::int as n from documents`)[0].n).toBe(1);
  await s2.end();

  // "Send me the pdf" sends it again, it isn't read as a new job.
  before = (await sentTo(request, ME)).length;
  await inbound(request, ME, text("Send me the pdf"));
  const again = await nextReply(request, ME, before, /Aquí está el PDF de la factura F-0001/);
  expect(again).toBeTruthy();
  await expect.poll(async () => (await sentTo(request, ME)).slice(before).some((m) => m.doc?.includes("/api/whatsapp/pdf/"))).toBe(true);

  // "1": Juan hasn't agreed to WhatsApp from Loro's number; texts are connected, so it goes by text.
  before = (await sentTo(request, ME)).length;
  await inbound(request, ME, text("1"));
  await nextReply(request, ME, before, /Enviada a Juan por mensaje de texto/);

  // A typed request makes a second draft; the invoice page sends it from his own WhatsApp.
  before = (await sentTo(request, ME)).length;
  await inbound(request, ME, text("Factura para Juan, pintar la cocina 2200"));
  await nextReply(request, ME, before, /Factura F-0002 — Juan/);
  await page.goto("/documents");
  await page.getByText("F-0002").first().click();
  await expect(page).toHaveURL(/\/documents\/[0-9a-f-]{36}/);
  const docUrl = page.url();
  await expect(page.getByText("Hecha por WhatsApp por")).toBeVisible();
  await expect(page.getByTestId("share-whatsapp")).toHaveAttribute("href", /^https:\/\/wa\.me\/13015550100\?text=Hola%20Juan%2C%20te%20mando%20la%20factura%20F-0002/);
  await expect(page.getByTestId("send-whatsapp")).toHaveCount(0);
  const [popup] = await Promise.all([page.waitForEvent("popup").catch(() => null), page.getByTestId("share-whatsapp").click()]);
  await popup?.close();
  await page.getByTestId("shared-mark-sent").click();
  await expect(page.getByText("Enviada desde el WhatsApp de")).toBeVisible();

  // Juan agrees to WhatsApp → Loro's number sends the approved template, and his reply is passed on.
  const s3 = db();
  const [c] = await s3`select id from customers where name = 'Juan'`;
  await s3.end();
  await page.goto(`/clients/${c.id}`);
  await page.getByTestId("client-whatsapp-ok").check();
  await page.getByTestId("save-client").click();
  await expect(page.getByText("Cliente guardado.")).toBeVisible();
  await page.goto(docUrl);
  await page.getByTestId("send-whatsapp").click();
  await expect(page.getByRole("status")).toContainText("✓");
  const tpl = (await sentTo(request, JUAN)).at(-1)!;
  expect(tpl.template?.name).toBe("loro_invoice_es");
  expect(tpl.template?.params.slice(0, 3)).toEqual(["Juan", "Pintura Hernández", "F-0002"]);

  before = (await sentTo(request, ME)).length;
  await inbound(request, JUAN, text("¿Puedo pagar el viernes?"));
  const fwd = await nextReply(request, ME, before, /Juan \(F-0002\) respondió/);
  expect(fwd.body).toContain("¿Puedo pagar el viernes?");
});

// The same number keeps talking: thanks, a job in his own words, "make it shorter", approval and
// small talk. Nothing is made out of courtesy, and the draft keeps its professional wording.
test("talks like a person: thanks, a job in his words, a shorter version, and small talk", async ({ page, request }) => {
  const count = async () => {
    const s = db();
    const [{ n }] = await s`select count(*)::int as n from documents`;
    await s.end();
    return n as number;
  };
  const docsBefore = await count();
  await signIn(page);

  // "Gracias" is answered, and is not a job.
  let before = (await sentTo(request, ME)).length;
  await inbound(request, ME, text("Muchas gracias Loro"));
  const welcome = await nextReply(request, ME, before, /De nada/);
  expect(welcome.body).toBe("¡De nada!");
  expect(await count()).toBe(docsBefore);

  // Work told plainly, with no client and no price: he sees how it reads, and is asked only for those two.
  before = (await sentTo(request, ME)).length;
  await inbound(request, ME, text("pinté la sala y arreglé unos huecos en la pared"));
  const wording = await nextReply(request, ME, before, /Así la redacté/);
  expect(wording.body).toContain("*Pintura interior de sala y retoque de pared*");
  expect(wording.body).toContain("seguido de la aplicación profesional de pintura");
  expect(wording.body).toContain("¿Para qué cliente es? ¿Y cuánto le cobras?");
  expect(wording.body).not.toContain("$900");
  expect(await count()).toBe(docsBefore);

  before = (await sentTo(request, ME)).length;
  await inbound(request, ME, text("es para Juan, 1200"));
  const draft = await nextReply(request, ME, before, /Factura F-\d{4} — Juan/);
  expect(draft.body).toContain("*Pintura interior de sala y retoque de pared*");
  expect(draft.body).toContain("*Total: $1,200.00*");
  expect(await count()).toBe(docsBefore + 1);

  // "Hazla más corta": the same draft, reworded, same price, no menu again.
  before = (await sentTo(request, ME)).length;
  await inbound(request, ME, text("hazla más corta"));
  const shorter = await nextReply(request, ME, before, /Listo, la dejé más corta/);
  expect(shorter.body).toContain("Pintura interior de la sala con retoque de pared.");
  expect(shorter.body).toContain("*Total: $1,200.00*");
  expect(shorter.body).not.toContain("1. Enviar al cliente");
  expect(await count()).toBe(docsBefore + 1);

  // Approval is not Send: it stays a draft.
  before = (await sentTo(request, ME)).length;
  await inbound(request, ME, text("perfecto, gracias"));
  await nextReply(request, ME, before, /De nada/);
  // Small talk afterwards makes nothing.
  before = (await sentTo(request, ME)).length;
  await inbound(request, ME, text("qué calor hace hoy"));
  await nextReply(request, ME, before, /aquí andamos/);
  expect(await count()).toBe(docsBefore + 1);
  const s = db();
  const [doc] = await s`select id, status, items from documents order by created_at desc limit 1`;
  await s.end();
  expect(doc.status).toBe("draft");
  expect(doc.items[0]).toMatchObject({ description: "Pintura interior de sala y retoque de pared", detail: "Pintura interior de la sala con retoque de pared.", unitPriceCents: 120000 });

  // The document shows the title with its sentences under it.
  await page.goto(`/documents/${doc.id}`);
  await expect(page.getByText("Pintura interior de sala y retoque de pared").first()).toBeVisible();
  await expect(page.getByText("Pintura interior de la sala con retoque de pared.").first()).toBeVisible();
});
