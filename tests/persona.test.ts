import { describe, expect, it } from "vitest";
import { ack, flavor, friend, lines } from "@/lib/persona";
import { openaiInstructions, openaiVoiceFor, speaksLocal } from "@/lib/voice";

const pe = { lang: "es" as const, country: "PE", local: true };
const hn = { lang: "es" as const, country: "HN", local: true };
const neutral = { lang: "es" as const, country: "PE", local: false };
const en = { lang: "en" as const, country: "PE", local: false };

describe("how Loro talks", () => {
  it("uses what friends call each other in the owner's country, only when he speaks that way", () => {
    expect(friend(pe)).toBe("causa");
    expect(friend(hn)).toBe("maje");
    expect(friend(neutral)).toBe("");
    expect(friend(en)).toBe("");
    expect(friend({ lang: "es", country: "US", local: true })).toBe("");
  });

  it("answers at once in his manner, and not always with the same words", () => {
    expect(ack(pe, 0)).toBe("Ya, causa, ahorita te la armo.");
    expect(ack(hn, 0)).toBe("Dale, maje, ya te la armo.");
    expect(ack(neutral, 0)).toBe("Dale, ya te la armo.");
    expect(ack(en, 0)).toBe("Got it, putting it together.");
    expect(new Set([0, 1, 2].map((i) => ack(pe, i))).size).toBe(3);
    for (const t of [pe, hn, neutral, en]) for (const l of Object.values(lines(t))) expect(l.length).toBeGreaterThan(1);
  });

  it("changes only the opener of a standard line: every amount and name stays as it was", () => {
    const summary = "Listo. Una factura para María: Pintura de sala, $450. Total: $450.";
    expect(flavor(summary, pe, 0)).toBe("¡Listo, causa! Una factura para María: Pintura de sala, $450. Total: $450.");
    // Neutral Spanish and English keep the standard wording.
    expect(flavor(summary, neutral, 1)).toBe(summary);
    expect(flavor("Done. An invoice for Maria: Painting, $450. Total: $450.", en, 0)).toBe("Done. An invoice for Maria: Painting, $450. Total: $450.");
    expect(flavor("No te escuché. Toca el círculo y dime el cliente, el trabajo y el precio.", hn)).toBe("No te escuché, maje. Toca el círculo y dime el cliente, el trabajo y el precio.");
    expect(flavor("No te escuché. Toca el círculo.", neutral)).toBe("No te escuché. Toca el círculo.");
    expect(flavor("Bien. ¿Cuántas manos de pintura?", pe, 0)).toBe("Va, causa. ¿Cuántas manos de pintura?");
  });

  it("leaves alone a line that isn't one of his standard ones, or is already in his manner", () => {
    expect(flavor("¿Cuántas manos de pintura?", pe)).toBe("¿Cuántas manos de pintura?");
    const once = flavor("Listo. Total: $450.", pe, 0);
    expect(flavor(once, pe, 3)).toBe(once);
  });
});

describe("Loro's voice follows what the owner answered at setup", () => {
  it("speaks with his country's accent when it isn't the US, and US Latino otherwise", () => {
    expect(speaksLocal("es", "PE")).toBe(true);
    expect(speaksLocal("es", "US")).toBe(false);
    expect(speaksLocal("es", "XX")).toBe(false);
    expect(speaksLocal("en", "PE")).toBe(false);
    expect(speaksLocal("es", "PE", "openai:cedar:us")).toBe(false);
    expect(speaksLocal("es", "PE", "openai:marin:local")).toBe(true);
    expect(openaiVoiceFor("es", "", "PE", "male").name).toBe("openai:cedar:local");
    expect(openaiVoiceFor("es", "", "HN", "female").name).toBe("openai:marin:local");
    expect(openaiVoiceFor("es", "", "US", "female").name).toBe("openai:marin:us");
    expect(openaiVoiceFor("es", null).name).toBe("openai:cedar:us");
    expect(openaiVoiceFor("en", "", "PE", "female").name).toBe("openai:marin:en");
  });

  it("keeps a voice he picked himself", () => {
    expect(openaiVoiceFor("es", "openai:coral:us", "PE", "male").name).toBe("openai:coral:us");
  });

  it("is told to sound like a friend from that country, never an announcer", () => {
    const i = openaiInstructions("openai:cedar:local", "PE", "es");
    expect(i).toContain("Perú");
    expect(i).toContain("amigo");
    expect(i).toContain("Nunca como locutor");
    expect(openaiInstructions("openai:cedar:us", "PE", "es")).not.toContain("Perú");
    expect(openaiInstructions("openai:cedar:en", "PE", "en")).toContain("buddy");
  });
});
