import { describe, expect, it } from "vitest";
import { cleanAddress, mapsUrl, normalizePhone, validateDraft } from "@/lib/validate";

const good = {
  kind: "invoice",
  lang: "es",
  customer: { name: "Juan Pérez", email: "JUAN@example.com", phone: "(301) 555-0100" },
  business: { name: "Pintura Hernández", phone: "301-555-0199" },
  items: [{ description: "Pintar cocina", quantity: 1, unitPriceCents: 220000, source: "said" }],
  state: "md",
  taxEnabled: true,
  taxRate: 6,
  dueDays: 15,
  reminderDays: 7,
  lateFee: { type: "flat", amountCents: 2500, graceDays: 5 },
  paymentMethods: { zelle: { enabled: true, handle: "301-555-0199" }, cash: { enabled: true } },
};

describe("validateDraft", () => {
  it("accepts a complete draft and cleans it", () => {
    const r = validateDraft(good);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.customer.email).toBe("juan@example.com");
    expect(r.value.customer.phone).toBe("+13015550100");
    expect(r.value.state).toBe("MD");
    expect(r.value.taxRate).toBe(6);
  });

  it("refuses an unconfirmed suggested price", () => {
    const r = validateDraft({ ...good, items: [{ description: "Ventanas", quantity: 3, unitPriceCents: 40000, source: "suggested" }] });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join()).toMatch(/Confirm the suggested price/);
    const ok = validateDraft({ ...good, items: [{ description: "Ventanas", quantity: 3, unitPriceCents: 40000, source: "suggested", confirmed: true }] });
    expect(ok.ok).toBe(true);
  });
  it("keeps the sentences under an item's title, trimmed and within their limit", () => {
    const r = validateDraft({ ...good, items: [{ description: "Pintura interior", detail: "  Se realizó el servicio de pintura interior.  ", quantity: 1, unitPriceCents: 220000, source: "said" }, { description: "Otra", detail: "x".repeat(900), quantity: 1, unitPriceCents: 100, source: "typed" }, { description: "Sin detalle", quantity: 1, unitPriceCents: 100, source: "typed" }] });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.items[0].detail).toBe("Se realizó el servicio de pintura interior.");
    expect(r.value.items[1].detail!.length).toBe(400);
    expect("detail" in r.value.items[2]).toBe(false);
  });

  it("needs a way to get paid and the details for it", () => {
    const none = validateDraft({ ...good, paymentMethods: {} });
    expect(none.ok).toBe(false);
    const blank = validateDraft({ ...good, paymentMethods: { check: { enabled: true, payableTo: "" } } });
    expect(blank.ok).toBe(false);
    const http = validateDraft({ ...good, paymentMethods: { card: { enabled: true, link: "http://pay.example.com" } } });
    expect(http.ok).toBe(false);
  });

  it("drops tax when it's off and late fees/reminders on estimates", () => {
    const r = validateDraft({ ...good, kind: "estimate", taxEnabled: false });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.taxRate).toBe(0);
    expect(r.value.lateFee).toEqual({ type: "none" });
    expect(r.value.reminderDays).toBe(0);
  });

  it("refuses bad numbers and unknown states", () => {
    for (const bad of [
      { taxRate: 45 },
      { state: "ZZ" },
      { reminderDays: 5 },
      { items: [] },
      { items: [{ description: "x", quantity: 0, unitPriceCents: 100 }] },
      { items: [{ description: "x", quantity: 1, unitPriceCents: 10.5 }] },
      { lateFee: { type: "percent", percent: 25, graceDays: 0 } },
      { customer: { name: "" } },
      { customer: { name: "Juan", phone: "555" } },
    ]) {
      expect(validateDraft({ ...good, ...bad }).ok, JSON.stringify(bad)).toBe(false);
    }
  });

  it("normalizes US phone numbers", () => {
    expect(normalizePhone("1 (240) 555-0101")).toBe("+12405550101");
    expect(normalizePhone("")).toBe("");
    expect(normalizePhone("12345")).toBeNull();
  });
});

describe("the job address", () => {
  it("is one clean line: no control characters or line breaks, spaces collapsed, at most 300 characters", () => {
    expect(cleanAddress("  12345 Old Georgetown Road,\n  Apartment 1204,\tNorth  Bethesda, MD 20852 \u0000 ")).toBe("12345 Old Georgetown Road, Apartment 1204, North Bethesda, MD 20852");
    expect(cleanAddress("Calle\u0007 Ocho\u2028#12\r\nMiami")).toBe("Calle Ocho #12 Miami");
    expect(cleanAddress("Avenida Peña 45, Ñuñoa")).toBe("Avenida Peña 45, Ñuñoa");
    expect(cleanAddress("x".repeat(299) + " yz")).toBe("x".repeat(299));
    expect(cleanAddress("x".repeat(400))).toHaveLength(300);
    for (const v of [undefined, null, 42, {}, ["a"], "", "   \n "]) expect(cleanAddress(v)).toBe("");
  });

  it("is optional on a draft: cleaned when sent, left out when the request didn't carry it", () => {
    const sent = validateDraft({ ...good, jobAddress: "  4500 Georgia Avenue,\n Washington  " });
    expect(sent.ok && sent.value.jobAddress).toBe("4500 Georgia Avenue, Washington");
    const empty = validateDraft({ ...good, jobAddress: "" });
    expect(empty.ok && empty.value.jobAddress).toBe("");
    // Missing, or not text: the key isn't there at all, so an edit keeps what the document has.
    for (const body of [good, { ...good, jobAddress: null }, { ...good, jobAddress: 20852 }]) {
      const r = validateDraft(body);
      expect(r.ok).toBe(true);
      if (r.ok) expect("jobAddress" in r.value).toBe(false);
    }
    // Too long is cut, never refused: an address never blocks saving.
    const long = validateDraft({ ...good, jobAddress: "a".repeat(900) });
    expect(long.ok && long.value.jobAddress?.length).toBe(300);
  });

  it("links to the map with the address safely encoded", () => {
    expect(mapsUrl("12 Oak St #4, Rockville & Co?")).toBe("https://www.google.com/maps/search/?api=1&query=12%20Oak%20St%20%234%2C%20Rockville%20%26%20Co%3F");
  });
});
