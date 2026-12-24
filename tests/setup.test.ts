import { describe, expect, it } from "vitest";
import { stepOfError, validateSetup } from "@/lib/setup";
import { validatePayment } from "@/lib/validate";
import { paymentLines } from "@/lib/document-text";

const base = {
  business: { name: "Techos Díaz", ownerName: "Rosa", phone: "2405550142", email: "", address: "", website: "" },
  trade: "roofing", state: "VA", taxRate: 0, dueDays: 15, reminderDays: 7,
  paymentMethods: { cash: { enabled: true } }, country: "US", voiceGender: "female", lang: "es",
};

describe("setup: registration, EIN and payment methods", () => {
  it("takes several kinds of work, as a list or joined, and refuses one that isn't a trade", () => {
    const many = validateSetup({ ...base, trade: undefined, trades: ["painting", "drywall", "painting"] });
    expect(many.ok && many.value.trade).toBe("painting,drywall");
    const joined = validateSetup({ ...base, trade: "roofing, flooring" });
    expect(joined.ok && joined.value.trade).toBe("roofing,flooring");
    const none = validateSetup({ ...base, trade: "" });
    expect(none.ok && none.value.trade).toBe("");
    const bad = validateSetup({ ...base, trade: "painting,astronaut" });
    expect(bad.ok).toBe(false);
  });

  it("keeps how the business is registered and whether it has an EIN; both may be left unanswered", () => {
    const ok = validateSetup({ ...base, legalEntity: "llc", hasEin: true });
    expect(ok.ok && ok.value).toMatchObject({ legalEntity: "llc", hasEin: true });
    const none = validateSetup(base);
    expect(none.ok && none.value).toMatchObject({ legalEntity: null, hasEin: null });
    const bad = validateSetup({ ...base, legalEntity: "partnership", hasEin: "yes" });
    expect(bad.ok ? [] : bad.errors.map((e) => e.split(":")[0])).toEqual(["legalEntity", "hasEin"]);
  });

  it("sends each error back to its step", () => {
    expect(stepOfError("legalEntity: x")).toBe(2);
    expect(stepOfError("business.website: x")).toBe(2);
    expect(stepOfError("business.phone: x")).toBe(3);
    expect(stepOfError("state: x")).toBe(4);
    expect(stepOfError("payment.venmo: x")).toBe(5);
    expect(stepOfError("country: x")).toBe(6);
  });

  it("takes Venmo, needs its username, and prints it on the invoice", () => {
    const errors: string[] = [];
    expect(validatePayment({ venmo: { enabled: true, handle: "@techosdiaz" } }, errors)).toEqual({ venmo: { enabled: true, handle: "@techosdiaz" } });
    expect(errors).toEqual([]);
    validatePayment({ venmo: { enabled: true, handle: " " } }, errors);
    expect(errors[0]).toMatch(/^payment\.venmo:/);
    expect(paymentLines({ lang: "es", paymentMethods: { venmo: { enabled: true, handle: "@techosdiaz" }, bank: { enabled: true, details: "Banco X" } } }))
      .toEqual(["Venmo: @techosdiaz", "Depósito, ACH o transferencia (wire): Banco X"]);
  });
});

describe("the app's recording as WAV", () => {
  it("is 16 kHz mono 16-bit with a valid header and the right length", async () => {
    const { toWav } = await import("@/components/useSpeech");
    const second = new Float32Array(48000).map((_, i) => Math.sin(i / 10) * 0.5);
    const wav = toWav([second.slice(0, 24000), second.slice(24000)], 48000);
    const b = new DataView(await wav.arrayBuffer());
    const tag = (o: number) => String.fromCharCode(...[0, 1, 2, 3].map((k) => b.getUint8(o + k)));
    expect([tag(0), tag(8), tag(12), tag(36)]).toEqual(["RIFF", "WAVE", "fmt ", "data"]);
    expect(b.getUint32(24, true)).toBe(16000);
    expect(b.getUint32(40, true)).toBe(16000 * 2);
    expect(wav.type).toBe("audio/wav");
  });
});

describe("checks in Spanish", () => {
  it("turns each check into plain Spanish, and drops the field name in English", async () => {
    const { errorText } = await import("@/lib/error-text");
    expect(errorText("payment: Choose at least one way to get paid.", "es")).toBe("Escoge por lo menos una forma de pago.");
    expect(errorText('items.0: Confirm the suggested price for "Pintura".', "es")).toBe("Confirma el precio sugerido de «Pintura».");
    expect(errorText("payment: Choose at least one way to get paid.", "en")).toBe("Choose at least one way to get paid.");
    expect(errorText("weird: Something new.", "es")).toBe("Something new.");
  });
});

describe("Loro's voice in pieces", () => {
  it("says something short in one breath, and cuts a long one so he can start quickly", async () => {
    const { speakPieces } = await import("@/components/useVoice");
    const short = "Listo. Hice la factura F-0001 para Juan, por $2,200. Te mandé el PDF. Dime uno para enviarla, dos para editarla.";
    expect(speakPieces(short)).toEqual([short]);
    const long = "Listo. Hice la factura F-0001 para Juan Hernández Castellanos, por $2,200 en total con todo incluido. Te mandé el PDF para que la revises con calma antes de enviarla. Dime uno para enviarla, dos para editarla o tres para cancelarla.";
    const pieces = speakPieces(long);
    expect(pieces.length).toBeGreaterThanOrEqual(2);
    expect(pieces.join(" ")).toBe(long);
    expect(speakPieces("Hola")).toEqual(["Hola"]);
    expect(speakPieces("¿Para quién es? Dime el nombre.")).toEqual(["¿Para quién es? Dime el nombre."]);
  });
});
