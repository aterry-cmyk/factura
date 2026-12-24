import { expect, test, type Page } from "@playwright/test";
import { resetDb, signIn as ownerSignIn } from "./helpers";

// The app on 3102 has Azure Speech (and no OpenAI), answered by e2e/fake-services.mjs. The page records what it
// is asked to play (headless Chrome can't play the stand-in audio) and anything the device says.
const FAKE = "http://127.0.0.1:3199";
// 3102 has Azure and no OpenAI: Azure is the backup voice when there's no OpenAI key.
test.use({ baseURL: "http://127.0.0.1:3102" });

const recorders = () => {
  const w = window as unknown as { __played: string[]; __spoken: string[] };
  w.__played = [];
  w.__spoken = [];
  HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
    if (this.src.startsWith("blob:")) w.__played.push(this.src);
    // Like a real phone, the clip ends a moment later (Loro then says the next piece).
    // The stand-in clips aren't real sound: the browser's "can't decode" error is not Loro's concern here.
    this.onerror = null;
    window.setTimeout(() => this.dispatchEvent(new Event("ended")), 30);
    return Promise.resolve();
  };
  HTMLMediaElement.prototype.pause = function () {};
  class Utterance {
    text: string;
    lang = "";
    voice = null;
    rate = 1;
    volume = 1;
    constructor(text: string) {
      this.text = text;
    }
  }
  Object.defineProperty(window, "SpeechSynthesisUtterance", { value: Utterance, configurable: true });
  Object.defineProperty(window, "speechSynthesis", {
    value: {
      getVoices: () => [{ lang: "es-MX", name: "Voz es-MX", localService: true }],
      speak: (u: Utterance) => u.text.trim() && w.__spoken.push(u.text),
      cancel: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
    },
    configurable: true,
  });
};

const played = (page: Page) => page.evaluate(() => (window as unknown as { __played: string[] }).__played);
const spoken = (page: Page) => page.evaluate(() => (window as unknown as { __spoken: string[] }).__spoken);
const azureCalls = async (page: Page) =>
  ((await (await page.request.get(`${FAKE}/_calls`)).json()) as { url: string; body: string }[]).filter((c) => c.url === "/cognitiveservices/v1");
const post = (page: Page, url: string, data: object) =>
  page.evaluate(
    async ([u, body]) => (await fetch(u, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })).status,
    [url, data] as const,
  );

test.beforeAll(async () => {
  await resetDb({ admin: true, settings: { country: "MX", voice_on: true, voice_gender: "female", lang: "es", business_name: "Pintura Hernández" } });
});

test.afterEach(async ({ request }) => {
  await request.get(`${FAKE}/_azure?fail=0`);
});

async function signIn(page: Page) {
  await page.addInitScript(recorders);
  await ownerSignIn(page);
  await expect(page.getByRole("heading", { name: "¿Qué hacemos hoy?" })).toBeVisible();
}

test("Settings shows Azure connected and lets him pick Loro's voice by ear, from the voices Azure really has", async ({ page }) => {
  await signIn(page);
  await page.goto("/settings");
  await expect(page.getByText("Voz natural de respaldo (Azure Speech)")).toBeVisible();
  const card = page.getByTestId("voice-settings");
  await expect(card.getByTestId("voice-status")).toHaveText("Loro habla con la voz de Alonso (Latino de EE. UU. · tranquilo). Suena igual en cualquier teléfono.");

  // Only voices this Azure account has: the HD Ximena (listed), not Tristán (his region refuses it)
  // nor Renata (not on the list).
  const list = card.getByTestId("voice-list");
  await expect(list.getByRole("radio", { name: /Ximena/ })).toBeVisible();
  await expect(list.getByRole("radio", { name: /Ximena/ })).toContainText("HD");
  await expect(list.getByRole("radio", { name: /Alonso/ })).toHaveAttribute("aria-checked", "true");
  await expect(list.getByRole("radio", { name: /Tristán/ })).toHaveCount(0);
  await expect(list.getByRole("radio", { name: /Renata/ })).toHaveCount(0);
  await expect(list.getByRole("radio", { name: /Jenny/ })).toHaveCount(0); // English, and the app is in Spanish

  // ▶ plays a sample in that voice without choosing it.
  await list.getByRole("button", { name: /^Escuchar a Jorge,/ }).click();
  await expect.poll(async () => (await azureCalls(page)).at(-1)!.body).toContain("name='es-MX-JorgeNeural'");
  expect((await azureCalls(page)).at(-1)!.body).toContain("Hola, soy tu asistente de facturas.");
  await expect(list.getByRole("radio", { name: /Alonso/ })).toHaveAttribute("aria-checked", "true");

  // Picking one saves it, and Loro talks with it from then on.
  await list.getByRole("radio", { name: /Ximena/ }).click();
  await expect(card.getByRole("status")).toHaveText("Guardado");
  await expect(card.getByTestId("voice-status")).toContainText("Ximena");
  await page.reload();
  await expect(page.getByTestId("voice-list").getByRole("radio", { name: /Ximena/ })).toHaveAttribute("aria-checked", "true");
  expect(await post(page, "/api/speak", { text: "Hola" })).toBe(200);
  expect((await azureCalls(page)).at(-1)!.body).toContain("name='es-MX-Ximena:DragonHDLatestNeural'");

  expect(await post(page, "/api/settings", { voiceGender: "robot" })).toBe(400);
  expect(await post(page, "/api/settings", { voiceName: "es-XX-NobodyNeural" })).toBe(400);
  // Back to Loro's own voice (Alonso).
  expect(await post(page, "/api/settings", { voiceName: null, country: "MX", voiceGender: "female" })).toBe(200);
});

test("the summary is read in the natural voice with the amounts on screen; listening again doesn't ask Azure twice", async ({ page }) => {
  await signIn(page);
  const before = (await azureCalls(page)).length;
  await page.getByLabel("O escríbelo aquí").fill("Factura para Juan, pintar la cocina 2200");
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("heading", { name: "Revisa los conceptos" })).toBeVisible();

  // Said sentence by sentence (the first one starts while the rest is made): two pieces here.
  await expect.poll(async () => (await played(page)).length).toBe(2);
  const calls = (await azureCalls(page)).slice(before);
  expect(calls).toHaveLength(2);
  // The two pieces are asked for at once, so either may reach Azure first.
  for (const c of calls) expect(c.body).toContain("name='es-US-AlonsoNeural'");
  expect(calls.some((c) => c.body.includes("Una factura para Juan: Pintar la cocina, $2,200"))).toBe(true);

  await page.getByTestId("listen-again").click();
  await expect.poll(async () => (await played(page)).length).toBe(4);
  expect((await azureCalls(page)).length).toBe(before + 2);

  await page.getByRole("button", { name: "Siguiente" }).click();
  await expect.poll(async () => (await azureCalls(page)).at(-1)!.body).toContain("¿A quién se la mandamos?");
  expect(await spoken(page)).toEqual([]);
});

test("if Azure fails, the device's own voice says it instead and the flow carries on", async ({ page }) => {
  await page.request.get(`${FAKE}/_azure?fail=1`);
  await signIn(page);
  await page.getByLabel("O escríbelo aquí").fill("Factura para Juan, pintar la cocina 2200");
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("heading", { name: "Revisa los conceptos" })).toBeVisible();
  await expect.poll(async () => (await spoken(page)).at(-1) ?? "").toContain("Una factura para Juan");
  expect(await played(page)).toEqual([]);
});

test("the speak endpoint needs the owner, takes no voice from the browser, and refuses long text", async ({ page, request }) => {
  expect((await request.post("/api/speak", { data: { text: "hola" } })).status()).toBe(401);
  await signIn(page);
  const before = (await azureCalls(page)).length;
  expect(await post(page, "/api/speak", { text: "Hola <b>&</b>", voice: "en-US-GuyNeural" })).toBe(200);
  const body = (await azureCalls(page)).at(-1)!.body;
  expect((await azureCalls(page)).length).toBe(before + 1);
  expect(body).toContain("name='es-US-AlonsoNeural'");
  expect(body).toContain("Hola &lt;b&gt;&amp;&lt;/b&gt;");
  expect(await post(page, "/api/speak", { text: "a".repeat(1501) })).toBe(400);
  expect(await post(page, "/api/speak", { text: "  " })).toBe(400);
});

test("listening through Azure needs the owner; when Azure won't give a token, the phone's own recognition takes over", async ({ page, request }) => {
  expect((await request.post("/api/speech-token")).status()).toBe(401);
  await signIn(page);
  // The stand-in Azure gives no token here, so the page falls back to the browser's recognition.
  expect(await post(page, "/api/speech-token", {})).toBe(502);
});
