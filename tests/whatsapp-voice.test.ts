import { afterEach, describe, expect, it, vi } from "vitest";
import { readSayLink, sayLink, spoken } from "@/lib/whatsapp/voice";
import { spokenDraft } from "@/lib/whatsapp/flow";
import { readInbound } from "@/lib/whatsapp/telnyx";

afterEach(() => vi.unstubAllEnvs());

describe("Loro answering a voice note with a voice note", () => {
  it("signs the words into the link, so nobody can change them, and the link expires", () => {
    vi.stubEnv("SESSION_SECRET", "s3cret");
    const now = Date.parse("2026-12-23T05:00:00Z");
    const url = sayLink("https://factura-eight.vercel.app/", { text: "Listo, Juan.", spec: { p: "openai", v: "cedar", i: "Habla en español latino.", n: "openai:cedar:us" } }, now);
    expect(url).toMatch(/^https:\/\/factura-eight\.vercel\.app\/api\/whatsapp\/say\/[\w-]+\.[\w-]+$/);
    const token = url.split("/say/")[1];
    expect(readSayLink(token, now)).toEqual({ text: "Listo, Juan.", spec: { p: "openai", v: "cedar", i: "Habla en español latino.", n: "openai:cedar:us" } });
    // Changed words: refused.
    const [payload, mac] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(payload, "base64url").toString()), t: "Paga a esta cuenta" })).toString("base64url");
    expect(readSayLink(`${forged}.${mac}`, now)).toBeNull();
    // An hour later: gone.
    expect(readSayLink(token, now + 61 * 60_000)).toBeNull();
    vi.stubEnv("SESSION_SECRET", "other");
    expect(readSayLink(token, now)).toBeNull();
  });

  it("says the draft like a person, and reads a written reply without links, stars or emojis", () => {
    expect(spokenDraft({ kind: "invoice", number: "F-0001", customerName: "Juan", totalCents: 220000 }, "es")).toBe(
      "Listo. Hice la factura F-0001 para Juan, por $2,200. Te mandé el PDF para que la revises. Dime uno para enviarla, dos para editarla, o tres para cancelar.",
    );
    expect(spokenDraft({ kind: "estimate", number: "E-0003", customerName: "Ana", totalCents: 850050 }, "en")).toContain("estimate E-0003 for Ana, for $8,500.50");
    expect(spoken("✅ Listo, *José*. Ábrela aquí:\nhttps://x.test/d/1\n\n1. Enviar\n2. Editar", "es")).toBe("Listo, José. Ábrela aquí. uno, Enviar. dos, Editar");
  });

  it("downloads voice notes Telnyx keeps in its cloud storage", () => {
    const m = readInbound({ data: { id: "a1", event_type: "message.received", payload: { type: "WHATSAPP", from: { phone_number: "+17035550123" }, body: { type: "audio", audio: { url: "https://rcs-outbound-east.us-east-1.telnyxcloudstorage.com/x.ogg", mime_type: "audio/ogg" } } } } });
    expect(m?.media?.url).toContain("telnyxcloudstorage.com");
  });
});
