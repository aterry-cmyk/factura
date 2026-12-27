import { describe, expect, it } from "vitest";
import { emailContent } from "@/lib/deliver";
import { followUpGreeting, followUpLine, smsBody } from "@/lib/document-text";
import { firstSlot, scheduleProblem, scheduleWords } from "@/lib/send-later";
import { sampleDoc } from "./fixtures";

describe("when a document may be scheduled", () => {
  const now = new Date("2026-12-26T15:02:00Z");
  it("at least five minutes from now (a minute of clock slack), at most sixty days", () => {
    expect(scheduleProblem(new Date("2026-12-26T15:03:00Z"), now)).toBe("bad_time");
    expect(scheduleProblem(new Date("2026-12-26T14:00:00Z"), now)).toBe("bad_time");
    expect(scheduleProblem(new Date("2026-12-26T15:06:10Z"), now)).toBeNull();
    expect(scheduleProblem(new Date("2026-12-26T15:07:00Z"), now)).toBeNull();
    expect(scheduleProblem(new Date("2027-02-24T15:00:00Z"), now)).toBeNull();
    expect(scheduleProblem(new Date("2027-02-25T15:03:00Z"), now)).toBe("bad_time");
    expect(scheduleProblem(new Date("not a date"), now)).toBe("bad_time");
  });
  it("offers the first quarter-hour that is far enough ahead", () => {
    expect(firstSlot(now).toISOString()).toBe("2026-12-26T15:15:00.000Z");
    expect(firstSlot(new Date("2026-12-26T15:11:00Z")).toISOString()).toBe("2026-12-26T15:30:00.000Z");
    expect(firstSlot(new Date("2026-12-26T15:10:00Z")).toISOString()).toBe("2026-12-26T15:15:00.000Z");
    expect(scheduleProblem(firstSlot(now), now)).toBeNull();
  });
  it("says today and tomorrow in words, any other day by its date", () => {
    const at = (d: number, h: number) => new Date(2026, 11, d, h, 30);
    const here = new Date(2026, 11, 26, 9, 0);
    expect(scheduleWords(at(26, 17), "sms", "es", here)).toMatch(/^hoy a las 5:30\s?p\.\s?m\., por texto$/);
    expect(scheduleWords(at(27, 8), "email", "en", here)).toMatch(/^tomorrow at 8:30\s?AM, by email$/);
    expect(scheduleWords(new Date(2027, 0, 3, 8, 30), "whatsapp", "es", here)).toMatch(/^el 3 de enero a las 8:30\s?a\.\s?m\., por WhatsApp$/);
  });
});

describe("what a follow-up says", () => {
  const doc = sampleDoc({ customer: { name: "María López", company: "", email: "maria@example.com", phone: "+17035550123" }, number: "F-0012", totalCents: 135000, dueDate: "2027-01-04" });
  it("greets by first name and says why, in the document's language", () => {
    expect(followUpGreeting(doc)).toBe("Hola María: ");
    expect(followUpLine(doc, "unopened")).toBe("aquí está la factura F-0012 de Pintura Hernández LLC por $1,350.00.");
    expect(followUpLine(doc, "due_soon")).toBe("la factura F-0012 de Pintura Hernández LLC por $1,350.00 vence mañana.");
    expect(followUpLine(doc, "due", 135000)).toBe("la factura F-0012 de Pintura Hernández LLC por $1,350.00 vence hoy.");
    // Once it's overdue the amount is what is owed today, late charge included.
    expect(followUpLine(doc, "overdue", 137500)).toBe("la factura F-0012 de Pintura Hernández LLC por $1,375.00 venció el 4 de enero de 2027.");
    const en = { ...doc, lang: "en" as const };
    expect(followUpLine(en, "overdue", 137500)).toBe("invoice F-0012 from Pintura Hernández LLC for $1,375.00 was due on January 4, 2027.");
    expect(followUpLine({ ...en, kind: "estimate", number: "P-0003" }, "expiring")).toBe("estimate P-0003 from Pintura Hernández LLC for $1,350.00 is valid until January 4, 2027.");
  });
  it("the text is the greeting, the line and the link; with no name it just starts with a capital", () => {
    expect(smsBody(doc, "https://x.test", { followUp: "unopened" })).toBe(`Hola María: aquí está la factura F-0012 de Pintura Hernández LLC por $1,350.00. https://x.test/i/${doc.publicToken}`);
    expect(smsBody({ ...doc, customer: { ...doc.customer, name: "" } }, "https://x.test", { followUp: "due_soon" })).toMatch(/^La factura F-0012 /);
  });
  it("the email has its own subject per reason and the same line", () => {
    const due = emailContent(doc, "https://x.test", { followUp: "due_soon", today: "2027-01-03" });
    expect(due.subject).toBe("Vence mañana: Factura F-0012 de Pintura Hernández LLC");
    expect(due.text).toContain("La factura F-0012 de Pintura Hernández LLC por $1,350.00 vence mañana.");
    expect(due.text).toContain(`https://x.test/i/${doc.publicToken}#pagar`);
    expect(emailContent(doc, "https://x.test", { followUp: "overdue", today: "2027-01-20" }).subject).toBe("Recordatorio: Factura F-0012 de Pintura Hernández LLC");
    expect(emailContent(doc, "https://x.test", { followUp: "unopened", today: "2026-12-28" }).subject).toBe("Factura F-0012 — Pintura Hernández LLC");
    // An ordinary send is untouched.
    expect(emailContent(doc, "https://x.test", { today: "2026-12-28" }).text).toContain("Adjuntamos la factura F-0012");
  });
});
