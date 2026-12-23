import { randomBytes, sign } from "node:crypto";
import { testPrivateKey as KEY } from "./telnyx-test-key";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { db, resetDb, signIn } from "./helpers";

// Loro's own texting number (Telnyx SMS), with Telnyx and OpenAI replaced by e2e/fake-services.mjs:
// a contractor links his phone by text, texts Loro a job, gets the draft back by text and sends it.
// Runs on 3101, the server that has TELNYX_SMS_NUMBER.
test.use({ baseURL: "http://127.0.0.1:3101" });
const FAKE = "http://127.0.0.1:3199";
const HOOK = "http://127.0.0.1:3101/api/whatsapp/webhook";
const LORO = "+16505550100";
const ME = "+17035550122";

/** A text message to Loro's number, signed the way Telnyx signs it. */
async function texted(request: APIRequestContext, from: string, text: string, media?: { url: string; content_type: string }) {
  const raw = JSON.stringify({
    data: { id: `ev_${randomBytes(8).toString("hex")}`, event_type: "message.received", record_type: "event",
      payload: { direction: "inbound", type: media ? "MMS" : "SMS", from: { phone_number: from }, to: [{ phone_number: LORO }], text, media: media ? [media] : [] } },
  });
  const ts = String(Math.floor(Date.now() / 1000));
  const sig = sign(null, Buffer.from(`${ts}|${raw}`), KEY).toString("base64");
  return request.post(HOOK, { data: raw, headers: { "Content-Type": "application/json", "telnyx-signature-ed25519": sig, "telnyx-timestamp": ts } });
}

type Call = { url: string; body: string };
const textsTo = async (request: APIRequestContext, to: string): Promise<{ from: string; text: string }[]> => {
  const calls = (await (await request.get(`${FAKE}/_calls`)).json()) as Call[];
  return calls
    .filter((c) => c.url === "/v2/messages")
    .map((c) => JSON.parse(c.body) as { from: string; to: string; text: string })
    .filter((m) => m.to === to);
};
async function nextText(request: APIRequestContext, to: string, before: number, match: RegExp) {
  let found: { from: string; text: string } | undefined;
  await expect.poll(async () => {
    found = (await textsTo(request, to)).slice(before).find((m) => match.test(m.text));
    return Boolean(found);
  }, { timeout: 20_000, message: `no text matching ${match}` }).toBe(true);
  return found!;
}

test.afterAll(async () => {
  const sql = db();
  await sql`delete from usage_events where kind in ('whatsapp','transcribe_seconds')`;
  await sql.end();
});

test("link a phone by text message, text Loro a job, get the draft back by text", async ({ page, request }) => {
  await resetDb({ settings: { business_name: "Pintura Hernández" } });
  const setup = db();
  const [{ id: acct }] = await setup`select id from accounts`;
  await setup`update settings set payment_methods = ${setup.json({ zelle: { enabled: true, handle: "703-555-0199" } })} where account_id = ${acct}`;
  await setup`insert into customers (account_id, name, phone) values (${acct}, 'Juan', '+13015550100')`;
  await setup.end();
  await signIn(page);

  // Settings: the code, and a link that opens his messages with it written to Loro's number.
  await page.goto("/settings");
  await page.getByTestId("whatsapp-connect").click();
  const code = (await page.getByTestId("whatsapp-code").textContent())!.trim();
  await expect(page.getByTestId("sms-open")).toHaveAttribute("href", `sms:${LORO}?&body=${encodeURIComponent(code)}`);

  let before = (await textsTo(request, ME)).length;
  expect((await texted(request, ME, code)).status()).toBe(200);
  await expect(page.getByTestId("whatsapp-linked")).toContainText("(703) 555-0122", { timeout: 15_000 });
  const hello = await nextText(request, ME, before, /Listo, José/);
  expect(hello.from).toBe(LORO);
  // WhatsApp's *bold* doesn't show in a text: the stars are gone.
  expect(hello.text).not.toContain("*");

  // STOP is the carriers' word: Telnyx answers it, Loro stays out.
  before = (await textsTo(request, ME)).length;
  await texted(request, ME, "STOP");
  await texted(request, ME, "Factura para Juan, pintar la cocina 2200");
  const draft = await nextText(request, ME, before, /Factura F-0001 — Juan/);
  expect(draft.text).toContain("1. Enviar al cliente");
  // A text can't carry the PDF: its link is in the message.
  expect(draft.text).toMatch(/\/api\/whatsapp\/pdf\/[\w-]+\.[\w-]+/);
  expect((await textsTo(request, ME)).slice(before).some((m) => /^STOP/i.test(m.text) || /no te entend/i.test(m.text))).toBe(false);

  // A voice memo by text (MMS) is heard like a WhatsApp voice note.
  before = (await textsTo(request, ME)).length;
  await texted(request, ME, "", { url: `${FAKE}/media/voice.ogg`, content_type: "audio/ogg" });
  await nextText(request, ME, before, /Escuché: "Factura para Juan, pintar la cocina 2200"/);

  const sql = db();
  expect((await sql`select count(*)::int as n from documents`)[0].n).toBeGreaterThanOrEqual(1);
  await sql.end();
});
