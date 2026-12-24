import { describe, expect, it } from "vitest";
import { readAnswer, readTicket, ticketNumber } from "@/lib/support";

describe("a support ticket, checked", () => {
  it("needs a message of 5 to 2000 characters", () => {
    expect(readTicket({ message: "hola" })).toEqual({ ok: false, error: "message_missing" });
    expect(readTicket({ message: "   a   " })).toEqual({ ok: false, error: "message_missing" });
    expect(readTicket({})).toEqual({ ok: false, error: "message_missing" });
    expect(readTicket(null)).toEqual({ ok: false, error: "message_missing" });
    expect(readTicket({ message: "x".repeat(2001) })).toEqual({ ok: false, error: "message_long" });
    expect(readTicket({ message: "x".repeat(2000) }).ok).toBe(true);
    expect(readTicket({ message: "ayuda" }).ok).toBe(true);
  });

  it("defaults the topic to a problem and clips the optional details", () => {
    const r = readTicket({ message: "  No me deja enviar la factura.\r\n\r\n\r\n\r\nSale un error.  ", topic: "nope", screen: "s".repeat(120), appVersion: "v".repeat(60), device: "d".repeat(100) });
    expect(r).toEqual({
      ok: true,
      value: { message: "No me deja enviar la factura.\n\nSale un error.", topic: "problem", screen: "s".repeat(80), appVersion: "v".repeat(40), device: "d".repeat(80) },
    });
    expect(readTicket({ message: "Una idea para Loro", topic: "idea" })).toMatchObject({ ok: true, value: { topic: "idea", screen: "", appVersion: "", device: "" } });
    expect(readTicket({ message: "Una pregunta", topic: "question", screen: 7 })).toMatchObject({ ok: true, value: { topic: "question", screen: "" } });
  });

  it("numbers tickets S-0001, S-0012, S-12345", () => {
    expect([ticketNumber(1), ticketNumber("12"), ticketNumber(12345)]).toEqual(["S-0001", "S-0012", "S-12345"]);
  });

  it("reads the team's answer: a reply, a status, or both", () => {
    expect(readAnswer({ reply: "  Ya quedó.  " })).toEqual({ ok: true, value: { reply: "Ya quedó.", status: null } });
    expect(readAnswer({ status: "closed" })).toEqual({ ok: true, value: { reply: null, status: "closed" } });
    expect(readAnswer({ reply: "Listo", status: "closed" })).toEqual({ ok: true, value: { reply: "Listo", status: "closed" } });
    expect(readAnswer({ reply: "   " })).toEqual({ ok: false, error: "reply_missing" });
    expect(readAnswer({})).toEqual({ ok: false, error: "reply_missing" });
    expect(readAnswer({ reply: "x".repeat(4001) })).toEqual({ ok: false, error: "reply_long" });
    expect(readAnswer({ status: "done" })).toEqual({ ok: false, error: "status_invalid" });
  });
});
