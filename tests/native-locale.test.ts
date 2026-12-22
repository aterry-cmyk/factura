import { describe, expect, it } from "vitest";
import { nativeLocale } from "@/components/useSpeech";
import { COUNTRIES, localeFor } from "@/lib/voice";

// The iPhone's recognizer silently hears nothing in a Spanish it doesn't know (Peru, El Salvador…):
// every country must land on one it knows.
const IPHONE_KNOWS = ["es-US", "es-MX", "es-ES", "es-CL", "es-CO", "en-US"];

describe("nativeLocale", () => {
  it("gives the iPhone a Spanish it can hear, for every country", () => {
    for (const c of COUNTRIES) expect(IPHONE_KNOWS).toContain(nativeLocale(localeFor(c.code, "es"), "ios"));
    expect(nativeLocale("es-PE", "ios")).toBe("es-US");
    expect(nativeLocale("es-MX", "ios")).toBe("es-MX");
    expect(nativeLocale("en-US", "ios")).toBe("en-US");
  });
  it("leaves Android with the country's own Spanish", () => {
    expect(nativeLocale("es-PE", "android")).toBe("es-PE");
  });
});
