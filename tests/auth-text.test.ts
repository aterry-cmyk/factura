import { describe, expect, it } from "vitest";
import { authText, errorText, prettyPhone, tenDigits } from "@/lib/auth-text";

// The words and the phone formatting of the screens before sign-in.

describe("the phone field", () => {
  it("formats as he types, and Backspace never gets stuck on punctuation", () => {
    const typed = ["", "(7", "(70", "(703", "(703) 5", "(703) 55", "(703) 555", "(703) 555-0", "(703) 555-01", "(703) 555-012", "(703) 555-0123"];
    typed.forEach((shown, n) => expect(prettyPhone("7035550123".slice(0, n))).toBe(shown));
    // What is shown always reads back as the same digits, so deleting the last character drops a digit.
    for (let n = 1; n <= 10; n++) {
      const shown = prettyPhone("7035550123".slice(0, n));
      expect(tenDigits(shown)).toBe("7035550123".slice(0, n));
      expect(tenDigits(shown.slice(0, -1))).toBe("7035550123".slice(0, n - 1));
    }
  });
  it("reads ten digits from a pasted or autofilled number", () => {
    for (const raw of ["7035550123", "(703) 555-0123", "703.555.0123", "+1 703 555 0123", "1-703-555-0123", "+17035550123"]) expect(tenDigits(raw), raw).toBe("7035550123");
    expect(tenDigits("70355501234")).toBe("7035550123");
    expect(tenDigits("abc")).toBe("");
  });
});

describe("the words", () => {
  it("has a sentence in both languages for everything the phone sign-in can answer", () => {
    const codes = ["phone_invalid", "wait", "codes_too_many", "sms_setup", "sms_failed", "demo", "code_wrong", "code_expired", "phone_taken", "proof_expired", "invite_needed", "wrong_login", "too_many"];
    for (const lang of ["es", "en"] as const) {
      const t = authText(lang);
      for (const code of codes) expect(errorText(t, code), `${lang} ${code}`).not.toBe(t.errors.generic);
      expect(errorText(t, "something_new")).toBe(t.errors.generic);
    }
    expect(Object.keys(authText("en").errors).sort()).toEqual(Object.keys(authText("es").errors).sort());
  });
  it("the door's headline and buttons", () => {
    expect(authText("es")).toMatchObject({ doorLine1: "Tú hablas,", doorLine2: "Loro factura.", withPhone: "Continuar con teléfono", withEmail: "Continuar con correo" });
    expect(authText("en")).toMatchObject({ doorLine1: "You talk,", doorLine2: "Loro invoices.", withPhone: "Continue with phone", withEmail: "Continue with email" });
  });
});
