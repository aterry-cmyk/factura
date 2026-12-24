import { describe, expect, it } from "vitest";
import { compareDraft, editTotals, rate, type Line } from "@/lib/quality";

const line = (description: string, cents: number, over: Partial<Line> = {}): Line => ({ description, quantity: 1, unitPriceCents: cents, source: "said", ...over });

describe("what Loro wrote against what was saved", () => {
  it("calls a draft saved as written unchanged", () => {
    const d = [line("Pintar la cocina", 220000, { detail: "Dos manos." }), line("Materiales", 35000)];
    const r = compareDraft(d, [line("pintar la  cocina", 220000, { detail: "Dos manos.", source: "typed" }), line("Materiales", 35000)]);
    expect(r).toMatchObject({ drafted: 2, exact: 2, wording: 0, price: 0, quantity: 0, removed: 0, added: 0, unchanged: true });
  });

  it("sees a changed price, changed wording and a changed quantity, each on its own line", () => {
    const d = [line("Pintar la cocina", 220000), line("Cambio de puerta", 90000), line("Pintura interior", 300, { quantity: 400 })];
    const s = [line("Pintar la cocina", 250000), line("Instalación de puerta de entrada", 90000), line("Pintura interior", 300, { quantity: 450 })];
    const r = compareDraft(d, s);
    expect(r).toMatchObject({ drafted: 3, exact: 0, wording: 1, price: 1, quantity: 1, removed: 0, added: 0, unchanged: false });
    expect(r.lines.map((l) => [l.wording, l.price, l.quantity])).toEqual([[false, true, false], [true, false, false], [false, false, true]]);
    // The reworded line is paired with the saved line that kept its price, not with a stranger.
    expect(r.lines[1].saved?.description).toBe("Instalación de puerta de entrada");
  });

  it("counts a line he added and a line he took out", () => {
    const added = compareDraft([line("Pintar la cocina", 220000)], [line("Pintar la cocina", 220000), line("Materiales", 35000)]);
    expect(added).toMatchObject({ drafted: 1, exact: 1, added: 1, removed: 0, unchanged: false });
    expect(added.lines[1]).toMatchObject({ drafted: null, saved: { description: "Materiales" } });
    const removed = compareDraft([line("Pintar la cocina", 220000), line("Materiales", 35000)], [line("Materiales", 35000)]);
    expect(removed).toMatchObject({ drafted: 2, exact: 1, added: 0, removed: 1, unchanged: false });
    expect(removed.lines[0]).toMatchObject({ drafted: { description: "Pintar la cocina" }, saved: null });
  });

  it("counts a change to the detail as changed wording", () => {
    const r = compareDraft([line("Pintura", 100, { detail: "Una mano." })], [line("Pintura", 100, { detail: "Dos manos." })]);
    expect(r).toMatchObject({ exact: 0, wording: 1, unchanged: false });
  });

  it("tells a suggested price he kept from one he changed or dropped", () => {
    const d = [
      line("Cambio de ventanas", 145000, { source: "suggested" }),
      line("Limpieza", 20000, { source: "suggested" }),
      line("Retiro de escombro", 15000, { source: "suggested" }),
      line("Pintar la cocina", 220000),
    ];
    const s = [line("Cambio de ventanas", 145000, { source: "suggested" }), line("Limpieza", 25000, { source: "typed" }), line("Pintar la cocina", 220000)];
    expect(compareDraft(d, s).suggested).toEqual({ accepted: 1, changed: 1, removed: 1 });
    // A price he said himself is not a suggestion, whatever became of it.
    expect(compareDraft([line("A", 100)], [line("A", 200)]).suggested).toEqual({ accepted: 0, changed: 0, removed: 0 });
  });

  it("adds up many drafts, and leaves a cancelled one out of the line counts", () => {
    const t = editTotals([
      { drafted: [line("A", 100), line("B", 200)], saved: [line("A", 100), line("B", 200)] },
      { drafted: [line("C", 300)], saved: [line("C", 350), line("D", 50)] },
      { drafted: [line("E", 500)], saved: [line("E", 500)], cancelled: true },
    ]);
    expect(t).toEqual({
      drafts: 2, unchanged: 1, cancelled: 1, lines: 3, exact: 2, wording: 0, price: 1, quantity: 0, removed: 0, added: 1,
      suggested: { accepted: 0, changed: 0, removed: 0 },
    });
    expect(editTotals([])).toMatchObject({ drafts: 0, lines: 0, unchanged: 0 });
  });

  it("has no rate when there is nothing to divide by", () => {
    expect(rate(0, 0)).toBeNull();
    expect(rate(2, 3)).toBe(67);
    expect(rate(3, 3)).toBe(100);
    expect(rate(0, 5)).toBe(0);
  });
});
