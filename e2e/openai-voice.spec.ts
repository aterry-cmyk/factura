import { expect, test, type Page } from "@playwright/test";
import { resetDb, signIn as ownerSignIn } from "./helpers";

// The app on 3100 has OpenAI (and Azure as backup); Loro speaks with OpenAI, answered by e2e/fake-services.mjs. The page records what it
// is asked to play (headless Chrome can't play the stand-in audio) and anything the device says.
const FAKE = "http://127.0.0.1:3199";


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
type Speech = { voice: string; input: string; instructions: string; model: string; response_format: string };
const openaiCalls = async (page: Page) =>
  ((await (await page.request.get(`${FAKE}/_calls`)).json()) as { url: string; body: string }[])
    .filter((c) => c.url === "/v1/audio/speech").map((c) => JSON.parse(c.body) as Speech);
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

test("Loro speaks with his country's accent by default (he's from México), and he can pick another voice by ear", async ({ page }) => {
  await signIn(page);
  await page.goto("/settings");
  await expect(page.getByText("Voz natural (OpenAI)", { exact: true })).toBeVisible();
  const card = page.getByTestId("voice-settings");
  await expect(card.getByTestId("voice-status")).toHaveText("Loro habla con la voz de Cedar (Con el acento de tu país). Suena igual en cualquier teléfono.");
  const list = card.getByTestId("voice-list");
  await expect(list.getByRole("radio", { name: /Cedar.*Con el acento de tu país/ })).toHaveAttribute("aria-checked", "true");
  await expect(list.getByRole("radio", { name: /Inglés/ })).toHaveCount(0); // the app is in Spanish

  // ▶ a sample with his country's accent (México), without choosing it.
  await list.getByRole("button", { name: /^Escuchar a Marin, Con el acento de tu país/ }).click();
  await expect.poll(async () => (await openaiCalls(page)).at(-1)?.voice).toBe("marin");
  const sample = (await openaiCalls(page)).at(-1)!;
  expect(sample.instructions).toContain("alguien de México");
  expect(sample.instructions).toContain("Nunca como locutor");
  expect(sample.model).toBe("gpt-4o-mini-tts");
  expect(sample.input).toContain("Hola, soy tu asistente de facturas.");
  await expect(list.getByRole("radio", { name: /Cedar.*Con el acento de tu país/ })).toHaveAttribute("aria-checked", "true");

  // Picking it saves it, and Loro talks with it from then on.
  await list.getByRole("radio", { name: /Marin.*Con el acento de tu país/ }).click();
  await expect(card.getByRole("status")).toHaveText("Guardado");
  await page.reload();
  await expect(page.getByTestId("voice-list").getByRole("radio", { name: /Marin.*Con el acento de tu país/ })).toHaveAttribute("aria-checked", "true");
  expect(await post(page, "/api/speak", { text: "Hola" })).toBe(200);
  const used = (await openaiCalls(page)).at(-1)!;
  expect(used.voice).toBe("marin");
  expect(used.instructions).toContain("México");
  expect(await post(page, "/api/settings", { voiceName: "openai:robot:us" })).toBe(400);
  expect(await post(page, "/api/settings", { voiceName: null })).toBe(200);
});

test("the summary is read in Loro's voice, the way they talk in his country; if the voice service fails, the device speaks", async ({ page }) => {
  await signIn(page);
  await page.getByLabel("O escríbelo aquí").fill("Factura para Juan, pintar la cocina 2200");
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("heading", { name: "Revisa los conceptos" })).toBeVisible();
  await expect.poll(async () => (await played(page)).length).toBe(2);
  // The two pieces are asked for at once, so either may reach the voice service first.
  const said = (await openaiCalls(page)).slice(-2).find((c) => c.input.includes("Una factura para Juan"))!;
  expect(said.voice).toBe("cedar");
  expect(said.instructions).toContain("alguien de México");
  expect(said.input).toContain("Una factura para Juan: Pintar la cocina, $2,200");
  // He opens the way friends talk there; the facts after it are untouched.
  expect(said.input).toMatch(/^(¡Listo, compa!|Ya quedó, compa\.|Aquí está, compa\.) Una factura para Juan/);
  expect(await spoken(page)).toEqual([]);

  await page.request.get(`${FAKE}/_azure?fail=1`);
  await page.goto("/");
  await page.getByLabel("O escríbelo aquí").fill("Factura para Ana, pintar el baño 900");
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("heading", { name: "Revisa los conceptos" })).toBeVisible();
  await expect.poll(async () => (await spoken(page)).at(-1) ?? "").toContain("Una factura para Ana");
});
