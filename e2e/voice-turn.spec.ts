import { expect, test, type Page } from "@playwright/test";
import { db, resetDb, signIn } from "./helpers";

// Talking to Loro out loud, as the apps do it: POST /api/voice/turn with what was said. Talk comes
// back as words to say, at once and for free; work comes back as the draft with Loro's own words.

test.describe.configure({ mode: "serial" });

const turn = (page: Page, body: object) =>
  page.evaluate(async (b) => {
    const r = await fetch("/api/voice/turn", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) });
    return { status: r.status, json: await r.json().catch(() => null) };
  }, body);
const requests = async () => {
  const sql = db();
  const rows = await sql`select quantity from usage_events where kind = 'ai_request' order by id`;
  await sql.end();
  return rows.map((r) => Number(r.quantity));
};

test("signed out it answers 401; signed in, talk is talk and a job is a draft with Loro's own words", async ({ page, request }) => {
  await resetDb();
  expect((await request.post("http://127.0.0.1:3100/api/voice/turn", { data: { said: "hola" } })).status()).toBe(401);
  await signIn(page);

  const thanks = await turn(page, { said: "muchas gracias Loro", log: [{ who: "loro", text: "Ya quedó." }] });
  expect(thanks).toEqual({ status: 200, json: { intent: "chat", say: "¡De nada!" } });
  // Talking to Loro is not one of his plan's AI requests.
  expect((await requests()).reduce((a, b) => a + b, 0)).toBe(0);

  const job = await turn(page, { said: "pinté la sala de Juan, 1200", transcript: "pinté la sala de Juan, 1200" });
  expect(job.status).toBe(200);
  expect(job.json.intent).toBe("job");
  expect(job.json.parsed).toMatchObject({ kind: "invoice", customerName: "Juan", say: "Ya quedó la de Juan: la pintura de la sala. Échale un ojo." });
  expect(job.json.parsed.items[0]).toMatchObject({ description: "Pintura interior de sala y retoque de pared", unitPriceCents: 120000, source: "said", needsConfirm: false });
  // The job counted as one request.
  expect((await requests()).reduce((a, b) => a + b, 0)).toBe(1);

  // Nothing said is refused plainly; the same request through /api/parse carries his words too.
  expect((await turn(page, { said: " " })).status).toBe(400);
  const parsed = await page.evaluate(async () => (await fetch("/api/parse", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ transcript: "pinté la sala de Juan, 1200" }) })).json());
  expect(parsed.say).toBe("Ya quedó la de Juan: la pintura de la sala. Échale un ojo.");
});
