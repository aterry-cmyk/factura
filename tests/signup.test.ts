import { describe, expect, it } from "vitest";
import { cleanBirthday, readSignupProfile } from "@/lib/signup";

describe("the step-by-step sign-up", () => {
  const today = new Date("2026-12-22T12:00:00Z");
  it("takes a real birthday, nothing, or refuses one that can't be", () => {
    expect(cleanBirthday("1985-04-12", today)).toBe("1985-04-12");
    expect(cleanBirthday("", today)).toBeNull();
    expect(cleanBirthday(undefined, today)).toBeNull();
    expect(cleanBirthday("1985-02-30", today)).toBe(false);
    expect(cleanBirthday("12/04/1985", today)).toBe(false);
    expect(cleanBirthday("2015-01-01", today)).toBe(false); // under 16
    expect(cleanBirthday("1899-12-31", today)).toBe(false);
  });
  it("needs a cell, a business and a plan for a new business", () => {
    expect(readSignupProfile({ phone: "(703) 555-0123", company: " Pintura  Hernández ", plan: "crm", whatsapp: true }, { needsCompany: true }))
      .toEqual({ ok: true, value: { birthday: null, phone: "+17035550123", company: "Pintura Hernández", plan: "crm", whatsapp: true } });
    expect(readSignupProfile({ phone: "555", company: "X", plan: "free" }, { needsCompany: true })).toEqual({ ok: false, error: "phone_invalid" });
    expect(readSignupProfile({ phone: "7035550123", company: "", plan: "free" }, { needsCompany: true })).toEqual({ ok: false, error: "company_missing" });
    expect(readSignupProfile({ phone: "7035550123", company: "X", plan: "gold" }, { needsCompany: true })).toEqual({ ok: false, error: "plan_invalid" });
    expect(readSignupProfile({ phone: "7035550123", company: "X", plan: "free", birthday: "nope" }, { needsCompany: true })).toEqual({ ok: false, error: "birthday_invalid" });
  });
  it("someone joining a team names no business or plan", () => {
    expect(readSignupProfile({ phone: "7035550123" }, { needsCompany: false })).toMatchObject({ ok: true, value: { company: "", plan: null } });
  });
  it("offers two plans, and still takes \"free\" from an older app build as no plan asked for", () => {
    const base = { phone: "7035550123", company: "X" };
    expect(readSignupProfile({ ...base, plan: "invoicing" }, { needsCompany: true })).toMatchObject({ ok: true, value: { plan: "invoicing" } });
    expect(readSignupProfile({ ...base, plan: "crm" }, { needsCompany: true })).toMatchObject({ ok: true, value: { plan: "crm" } });
    expect(readSignupProfile({ ...base, plan: "free" }, { needsCompany: true })).toMatchObject({ ok: true, value: { plan: null } });
    // No plan at all, or one that was never offered, is still refused for a new business.
    expect(readSignupProfile(base, { needsCompany: true })).toEqual({ ok: false, error: "plan_invalid" });
    expect(readSignupProfile({ ...base, plan: "trial" }, { needsCompany: true })).toEqual({ ok: false, error: "plan_invalid" });
    expect(readSignupProfile({ ...base, plan: "comped" }, { needsCompany: true })).toEqual({ ok: false, error: "plan_invalid" });
  });
});
