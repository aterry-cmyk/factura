import { describe, expect, it } from "vitest";
import { approvedChangeCents, canDo, changeOrderLabel, changeOrderLine, changesToBill, validateChangeOrderInput, visibleToCustomer, type ChangeOrder } from "@/lib/change-orders";
import { moneySummary } from "@/lib/projects";

const co = (over: Partial<ChangeOrder> = {}): ChangeOrder => ({
  id: "c1", projectId: "p1", number: 1, title: "Extender el deck 2 m", description: "", amountCents: 80000, status: "approved", invoiceId: null,
  sentAt: null, decidedAt: null, decidedByName: "", createdAt: "", updatedAt: "", ...over,
});

describe("what the owner types", () => {
  it("needs a title and a non-zero whole-cent amount; a credit is allowed", () => {
    expect(validateChangeOrderInput({ title: "  Extender   el deck ", amountCents: 80000, description: " más tablas " })).toEqual({ ok: true, value: { title: "Extender el deck", amountCents: 80000, description: "más tablas" } });
    expect(validateChangeOrderInput({ title: "Quitar ventana", amountCents: -132000 }).ok).toBe(true);
    expect(validateChangeOrderInput({ title: "Quitar ventana", amountCents: "-500" })).toMatchObject({ ok: true, value: { amountCents: -500 } });
    expect(validateChangeOrderInput({ title: "", amountCents: 100 })).toEqual({ ok: false, errors: ["title: The change needs a title."] });
    expect(validateChangeOrderInput({ title: "x", amountCents: 0 }).ok).toBe(false);
    expect(validateChangeOrderInput({ title: "x", amountCents: 12.5 }).ok).toBe(false);
    expect(validateChangeOrderInput({ title: "x", amountCents: 1e12 }).ok).toBe(false);
    expect(validateChangeOrderInput(null).ok).toBe(false);
  });
});

describe("the status rules", () => {
  it("a draft can be edited, deleted or sent; a sent one only decided; a decided one never changes", () => {
    expect(canDo("draft", "edit")).toBe(true);
    expect(canDo("draft", "send")).toBe(true);
    expect(canDo("draft", "delete")).toBe(true);
    expect(canDo("draft", "approve")).toBe(false);
    expect(canDo("sent", "approve")).toBe(true);
    expect(canDo("sent", "decline")).toBe(true);
    expect(canDo("sent", "edit")).toBe(false);
    expect(canDo("sent", "send")).toBe(false);
    for (const s of ["approved", "declined"] as const) for (const a of ["edit", "send", "approve", "decline", "delete"] as const) expect(canDo(s, a)).toBe(false);
  });
  it("labels, lines and what the customer sees", () => {
    expect(changeOrderLabel(co({ number: 4 }))).toBe("CO-4");
    expect(changeOrderLine(co({ number: 4, title: "Ventanas eficientes" }), "es")).toBe("Orden de cambio CO-4: Ventanas eficientes");
    expect(changeOrderLine(co({ number: 4, title: "Energy efficient windows" }), "en")).toBe("Change order CO-4: Energy efficient windows");
    expect(visibleToCustomer([co({ status: "draft" }), co({ id: "c2", status: "sent" }), co({ id: "c3", status: "declined" })]).map((c) => c.id)).toEqual(["c2", "c3"]);
    expect(approvedChangeCents([co({ amountCents: 132000 }), co({ amountCents: -80000 }), co({ amountCents: 999, status: "sent" }), co({ amountCents: 999, status: "declined" })])).toBe(52000);
  });
});

describe("the money, one total", () => {
  const ms = [
    { amountCents: 1_000_000, status: "paid" as const, invoiceId: "inv1" },
    { amountCents: 2_000_000, status: "invoiced" as const, invoiceId: "inv2" },
    { amountCents: 1_220_000, status: "pending" as const, invoiceId: null },
  ];
  it("without changes, nothing moved: the contract is the total", () => {
    expect(moneySummary(ms)).toEqual({ paid: 1_000_000, invoiced: 2_000_000, remaining: 1_220_000, total: 4_220_000, initial: 4_220_000, changes: 0 });
  });
  it("approved changes join the total; billed ones follow their invoice; sent and declined ones don't count", () => {
    const summary = moneySummary(ms, [
      { amountCents: 1_030_000, status: "approved", invoiceId: null },
      { amountCents: 132_000, status: "approved", invoiceId: "inv2" },
      { amountCents: -80_000, status: "approved", invoiceId: "inv1" },
      { amountCents: 500_000, status: "sent", invoiceId: null },
      { amountCents: -500_000, status: "declined", invoiceId: null },
    ]);
    expect(summary).toEqual({ initial: 4_220_000, changes: 1_082_000, total: 5_302_000, paid: 920_000, invoiced: 2_132_000, remaining: 2_250_000 });
    expect(summary.paid + summary.invoiced + summary.remaining).toBe(summary.total);
  });
  it("bills every open approved addition with the next milestone, and each credit that still leaves the invoice at zero or above", () => {
    const open = [co({ amountCents: 80000 }), co({ id: "c2", amountCents: -50000 }), co({ id: "c3", amountCents: 100, invoiceId: "inv1" }), co({ id: "c4", amountCents: 100, status: "sent" })];
    expect(changesToBill(10_000, open).map((c) => c.id)).toEqual(["c1", "c2"]);
    expect(changesToBill(10_000, [co({ id: "c2", amountCents: -50000 })])).toEqual([]);
    expect(changesToBill(10_000, [co({ amountCents: 1000 }), co({ id: "c2", amountCents: -50000 })]).map((c) => c.id)).toEqual(["c1"]);
    // Smallest credit first: the −$300 fits, the −$900 would go below zero and waits; the invoice ends at exactly zero.
    expect(changesToBill(30_000, [co({ id: "big", amountCents: -90000 }), co({ id: "small", amountCents: -30000 })]).map((c) => c.id)).toEqual(["small"]);
  });
});
