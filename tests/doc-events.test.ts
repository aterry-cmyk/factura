import { describe, expect, it } from "vitest";
import { EVENT_LABELS, eventDetail, eventLabel, eventText } from "@/lib/doc-events";

describe("a document's history in words", () => {
  it("says each kind in the account's language, with who or what after it", () => {
    expect(eventText({ kind: "created", detail: "F-0001" }, "es")).toBe("Creada F-0001");
    expect(eventText({ kind: "created", detail: "F-0001" }, "en")).toBe("Created F-0001");
    expect(eventText({ kind: "sent_email", detail: "ana@example.com" }, "es")).toBe("Enviada por correo a ana@example.com");
    expect(eventText({ kind: "sent_sms", detail: "+13015550100" }, "en")).toBe("Texted to +13015550100");
    expect(eventText({ kind: "client_replied_whatsapp", detail: "Gracias, mañana pago" }, "es")).toBe("El cliente respondió por WhatsApp: Gracias, mañana pago");
  });

  it("says how and to whom a scheduled send and a follow-up went, and why Loro wrote", () => {
    expect(eventText({ kind: "sent_scheduled", detail: "email:maria@example.com" }, "es")).toBe("Enviada a la hora programada por correo a maria@example.com");
    expect(eventText({ kind: "sent_scheduled", detail: "sms:+17035550123" }, "en")).toBe("Sent at the scheduled time by text to (703) 555-0123");
    expect(eventText({ kind: "follow_up", detail: "due_soon:sms:+17035550123" }, "es")).toBe("Loro le escribió al cliente por mensaje de texto a (703) 555-0123: un día antes de que venza");
    expect(eventText({ kind: "follow_up", detail: "overdue:email:maria@example.com" }, "en")).toBe("Loro wrote to the client by email to maria@example.com: because it's past due");
    expect(eventText({ kind: "contact_added", detail: "+17035550123 · maria@example.com" }, "es")).toBe("Contacto del cliente: (703) 555-0123 · maria@example.com");
    expect(eventText({ kind: "edited", detail: "" }, "es")).toBe("Editada");
    // Why a scheduled send failed is the provider's or the server's word: never shown.
    expect(eventText({ kind: "schedule_failed", detail: "sms:no_recipient" }, "es")).toBe("No se pudo mandar a la hora programada");
    expect(eventText({ kind: "follow_up_failed", detail: "Twilio 500" }, "en")).toBe("The automatic follow-up failed");
  });

  it("shows an online payment's cents as money", () => {
    expect(eventText({ kind: "paid_online", detail: "270300" }, "en")).toBe("Paid online: $2,703.00");
    expect(eventText({ kind: "paid_online", detail: "270300" }, "es")).toMatch(/^Pagada en línea: \$?\s?2,703\.00/);
  });

  it("never shows a provider's raw error", () => {
    expect(eventText({ kind: "sent_email_failed", detail: "550 5.1.1 mailbox unavailable: api key re_123" }, "es")).toBe("Falló el correo");
    expect(eventDetail({ kind: "reminder_whatsapp_failed", detail: "boom" }, "en")).toBe("");
  });

  it("leaves no stray space when there is nothing to add, and shows an unnamed kind as it is", () => {
    expect(eventText({ kind: "viewed", detail: "" }, "es")).toBe("👀 El cliente la abrió");
    expect(eventText({ kind: "something_new", detail: "" }, "en")).toBe("something_new");
    expect(eventLabel("something_new", "es")).toBe("something_new");
  });

  it("has both languages for every kind", () => {
    for (const [kind, pair] of Object.entries(EVENT_LABELS)) {
      expect(pair, kind).toHaveLength(2);
      expect(pair[0].trim(), kind).not.toBe("");
      expect(pair[1].trim(), kind).not.toBe("");
    }
  });
});
