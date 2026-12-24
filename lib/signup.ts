import { SIGNUP_PLANS, type SignupPlan } from "./plans";
import { normalizePhone } from "./validate";

// What the step-by-step sign-up asks besides name, email and password. Checked on the server;
// birthday is optional (some people won't give it), the cell is required (it's how Loro reaches them).

export interface SignupProfile {
  birthday: string | null;
  phone: string;
  company: string;
  /** The paid plan they asked for, to be switched on after the trial; null when none was picked. */
  plan: SignupPlan | null;
  whatsapp: boolean;
}

export type SignupProblem = "birthday_invalid" | "phone_invalid" | "company_missing" | "plan_invalid";

/** YYYY-MM-DD of a real date for someone at least 16 and born after 1900. */
export function cleanBirthday(raw: unknown, today = new Date()): string | null | false {
  if (raw === undefined || raw === null || raw === "") return null;
  if (typeof raw !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return false;
  const d = new Date(`${raw}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== raw) return false;
  const sixteen = new Date(Date.UTC(today.getUTCFullYear() - 16, today.getUTCMonth(), today.getUTCDate()));
  if (raw < "1900-01-01" || d > sixteen) return false;
  return raw;
}

export function readSignupProfile(raw: Record<string, unknown>, opts: { needsCompany: boolean }): { ok: true; value: SignupProfile } | { ok: false; error: SignupProblem } {
  const birthday = cleanBirthday(raw.birthday);
  if (birthday === false) return { ok: false, error: "birthday_invalid" };
  const phone = normalizePhone(typeof raw.phone === "string" ? raw.phone.slice(0, 40) : "");
  if (!phone) return { ok: false, error: "phone_invalid" };
  const company = typeof raw.company === "string" ? raw.company.replace(/\s+/g, " ").trim().slice(0, 120) : "";
  if (opts.needsCompany && !company) return { ok: false, error: "company_missing" };
  const picked = (SIGNUP_PLANS as readonly string[]).includes(raw.plan as string) ? (raw.plan as SignupPlan) : null;
  // "free" isn't offered any more, but app builds from before the trial still send it: it is accepted
  // and starts the same trial, with no plan asked for. Someone joining a team picks no plan at all.
  const legacyFree = raw.plan === "free";
  if (opts.needsCompany && !picked && !legacyFree) return { ok: false, error: "plan_invalid" };
  return { ok: true, value: { birthday, phone, company, plan: picked, whatsapp: raw.whatsapp === true } };
}
