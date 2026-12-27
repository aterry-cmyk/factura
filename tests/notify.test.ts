import { createHmac, generateKeyPairSync, verify } from "node:crypto";
import { describe, expect, it } from "vitest";
import { noticeFor, noticeText, type NoticeDoc } from "@/lib/notify";
import { EMAIL_EVENT_KIND, readEmailEvent, verifyResend } from "@/lib/email/webhook";
import { providerToken } from "@/lib/push/apns";
import { readWip, WIP_MAX_BYTES } from "@/lib/wip";

const doc: NoticeDoc = { id: "d1", kind: "invoice", number: "F-0007", customer: "Juan Pérez", totalCents: 220000, viewCount: 1 };

describe("what he hears about", () => {
  it("maps history entries to notices, and leaves his own actions out", () => {
    expect(noticeFor("sent_email")).toBe("sent");
    expect(noticeFor("sent_whatsapp")).toBe("sent");
    expect(noticeFor("reminder_sms")).toBe("reminder");
    expect(noticeFor("viewed")).toBe("viewed");
    expect(noticeFor("email_opened")).toBe("email_opened");
    expect(noticeFor("email_bounced")).toBe("bounced");
    expect(noticeFor("accepted_by_customer")).toBe("accepted");
    expect(noticeFor("paid_online")).toBe("paid");
    expect(noticeFor("client_replied_whatsapp")).toBe("replied");
    expect(noticeFor("sent_scheduled")).toBe("sent");
    expect(noticeFor("follow_up")).toBe("follow_up");
    expect(noticeFor("schedule_failed")).toBe("schedule_failed");
    // Failures, his own edits and marks: no notification.
    for (const k of ["follow_up_failed", "sent_scheduled_failed", "contact_added", "sent_email_failed", "created", "edited", "paid", "void", "shared_whatsapp", "email_delivered"]) expect(noticeFor(k)).toBeNull();
  });

  it("says it in his language, with the client, the document and the money", () => {
    expect(noticeText("viewed", "viewed", "", doc, "es")).toEqual({ title: "👀 Juan Pérez abrió la factura F-0007", body: "Acaba de abrirla por primera vez. $2,200.00.", url: "/documents/d1" });
    expect(noticeText("viewed", "viewed", "", { ...doc, viewCount: 3 }, "en").body).toBe("Looking at it again (3 times). $2,200.00.");
    expect(noticeText("sent", "sent_email", "juan@example.com", doc, "es").body).toBe("La factura F-0007 ($2,200.00) le llegó a Juan Pérez por correo.");
    expect(noticeText("paid", "paid_online", "150000", doc, "es").body).toBe("Recibiste $1,500.00 por la factura F-0007.");
    expect(noticeText("accepted", "accepted_by_customer", "Ana", { ...doc, kind: "estimate", number: "E-0002" }, "es").title).toBe("✅ Juan Pérez aceptó el estimado E-0002");
    expect(noticeText("bounced", "email_bounced", "juan@exmple.com", doc, "en").body).toContain("juan@exmple.com bounced");
    // What Loro did on its own, and a scheduled send that went out or couldn't.
    expect(noticeText("follow_up", "follow_up", "due_soon:sms:+13015550100", doc, "es").body).toBe("Loro le recordó a Juan Pérez su factura F-0007 por mensaje de texto.");
    expect(noticeText("follow_up", "follow_up", "unopened:email:juan@example.com", { ...doc, kind: "estimate", number: "P-0002" }, "en").body).toBe("Loro reminded Juan Pérez about estimate P-0002 by email.");
    expect(noticeText("sent", "sent_scheduled", "sms:+13015550100", doc, "es").body).toBe("La factura F-0007 ($2,200.00) le llegó a Juan Pérez por mensaje de texto.");
    expect(noticeText("schedule_failed", "schedule_failed", "sms:no_recipient", doc, "es").body).toBe("No pude mandar la factura F-0007 a Juan Pérez. Ábrela y mándala tú.");
    expect(noticeText("schedule_failed", "schedule_failed", "email:failed", { ...doc, kind: "estimate", number: "P-0002" }, "es").body).toBe("No pude mandar el estimado P-0002 a Juan Pérez. Ábrelo y mándalo tú.");
  });
});

describe("Resend's reports", () => {
  const secret = `whsec_${Buffer.from("a-test-secret-of-some-length!!").toString("base64")}`;
  const sign = (id: string, ts: string, body: string) =>
    `v1,${createHmac("sha256", Buffer.from(secret.slice(6), "base64")).update(`${id}.${ts}.${body}`).digest("base64")}`;
  const body = JSON.stringify({ type: "email.opened", created_at: "x", data: { email_id: "em_1", to: ["juan@example.com"], tags: { doc: "11111111-2222-3333-4444-555555555555" } } });
  const now = 1_800_000_000;

  it("accepts only Resend's signature, recent", () => {
    const ts = String(now);
    expect(verifyResend(body, { id: "msg_1", timestamp: ts, signature: sign("msg_1", ts, body) }, secret, now)).toBe(true);
    expect(verifyResend(body, { id: "msg_1", timestamp: ts, signature: `v1,bad v1,${sign("msg_1", ts, body).slice(3)}` }, secret, now)).toBe(true);
    expect(verifyResend(body + " ", { id: "msg_1", timestamp: ts, signature: sign("msg_1", ts, body) }, secret, now)).toBe(false);
    expect(verifyResend(body, { id: "msg_1", timestamp: String(now - 400), signature: sign("msg_1", String(now - 400), body) }, secret, now)).toBe(false);
    expect(verifyResend(body, { id: "msg_1", timestamp: ts, signature: sign("msg_1", ts, body) }, undefined, now)).toBe(false);
  });

  it("reads the email id, the address, the document tag (map or list) and the bounce", () => {
    expect(readEmailEvent(JSON.parse(body))).toMatchObject({ type: "email.opened", emailId: "em_1", to: "juan@example.com", documentId: "11111111-2222-3333-4444-555555555555" });
    const bounced = readEmailEvent({ type: "email.bounced", data: { email_id: "em_2", to: ["x@y.com"], tags: [{ name: "doc", value: "not-a-uuid" }], bounce: { type: "Permanent", message: "Mailbox does not exist" } } });
    expect(bounced).toMatchObject({ documentId: "", bounce: "Permanent: Mailbox does not exist" });
    expect(readEmailEvent({ type: "contact.created", data: {} })).toBeNull();
    expect(EMAIL_EVENT_KIND["email.sent"]).toBeUndefined();
  });
});

describe("Apple's provider token", () => {
  it("is an ES256 token Apple can check with the key's public half", () => {
    const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
    process.env.APNS_KEY_P8 = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    process.env.APNS_KEY_ID = "ABC123DEFG";
    process.env.APNS_TEAM_ID = "TEAM123456";
    const jwt = providerToken(1_700_000_000_000);
    const [h, c, sig] = jwt.split(".");
    expect(JSON.parse(Buffer.from(h, "base64url").toString())).toEqual({ alg: "ES256", kid: "ABC123DEFG" });
    expect(JSON.parse(Buffer.from(c, "base64url").toString())).toEqual({ iss: "TEAM123456", iat: 1_700_000_000 });
    expect(verify("sha256", Buffer.from(`${h}.${c}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(sig, "base64url"))).toBe(true);
    // Reused within the hour.
    expect(providerToken(1_700_000_000_000 + 10 * 60_000)).toBe(jwt);
  });
});

describe("work in progress", () => {
  it("keeps an object with a short label, and refuses anything else or anything huge", () => {
    expect(readWip({ label: "  Factura   para Juan ", data: { v: 1 } })).toEqual({ label: "Factura para Juan", data: { v: 1 } });
    expect(readWip({ data: [1] })).toBeNull();
    expect(readWip({ data: "x" })).toBeNull();
    expect(readWip({ data: { big: "x".repeat(WIP_MAX_BYTES) } })).toBeNull();
  });
});
