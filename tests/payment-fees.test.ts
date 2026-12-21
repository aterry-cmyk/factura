import { describe, expect, it } from "vitest";
import { bpsText, methodFeeCents, paymentOptions, validateMethodFees } from "@/lib/money";

const fees = { ach: { bps: 100, capCents: 1000 }, card: { bps: 285, capCents: 0 } };

describe("payment-method fees, from the owner's settings", () => {
  it("ACH: 1% up to the cap; card: 2.85% with no cap; whole cents, rounded once", () => {
    expect(methodFeeCents(50_000, fees.ach)).toBe(500);
    expect(methodFeeCents(850_000, fees.ach)).toBe(1000);
    expect(methodFeeCents(850_000, fees.card)).toBe(24_225);
    expect(methodFeeCents(180_000, fees.card)).toBe(5130);
    expect(methodFeeCents(1, fees.card)).toBe(0);
    expect(methodFeeCents(0, fees.card)).toBe(0);
    expect(methodFeeCents(100_000, { bps: 0, capCents: 0 })).toBe(0);
    expect(methodFeeCents(100_000, { bps: 100, capCents: 0 })).toBe(1000);
  });
  it("offers ACH first only when the business's account can take it, with each method's total", () => {
    expect(paymentOptions(850_000, fees, true)).toEqual([
      { method: "ach", feeCents: 1000, totalCents: 851_000 },
      { method: "card", feeCents: 24_225, totalCents: 874_225 },
    ]);
    expect(paymentOptions(850_000, fees, false).map((o) => o.method)).toEqual(["card"]);
  });
  it("writes basis points as a percent", () => {
    expect(bpsText(100)).toBe("1%");
    expect(bpsText(285)).toBe("2.85%");
    expect(bpsText(50)).toBe("0.5%");
    expect(bpsText(0)).toBe("0%");
  });
  it("takes the owner's numbers only within the limits", () => {
    expect(validateMethodFees({ achFeeBps: 100, achFeeCapCents: 1000, cardFeeBps: 285 })).toEqual({ ok: true, value: fees });
    expect(validateMethodFees({ achFeeBps: "50", achFeeCapCents: "0", cardFeeBps: "0" })).toEqual({ ok: true, value: { ach: { bps: 50, capCents: 0 }, card: { bps: 0, capCents: 0 } } });
    expect(validateMethodFees({ achFeeBps: 1001, achFeeCapCents: 1000, cardFeeBps: 285 })).toEqual({ ok: false, errors: ["achFeeBps: 0 to 1000."] });
    expect(validateMethodFees({ achFeeBps: 1.5, achFeeCapCents: -1, cardFeeBps: "x" }).ok).toBe(false);
    expect(validateMethodFees(null).ok).toBe(false);
  });
});
