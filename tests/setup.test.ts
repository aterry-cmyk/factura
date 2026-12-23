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
