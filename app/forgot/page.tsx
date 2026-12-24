import type { Metadata } from "next";
import Link from "next/link";
import { AuthShell } from "@/components/AuthShell";
import { authText, langParam } from "@/lib/auth-text";
import { ForgotForm } from "@/components/AuthForms";
import { emailConfigured } from "@/lib/send";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Contraseña" };

/** A forgotten password: an emailed one-time link. Without email, a link an admin makes in /admin. */
export default async function ForgotPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const lang = langParam((await searchParams).lang);
  const t = authText(lang);
  return (
    <AuthShell lang={lang} path="/forgot">
      <h1>{t.forgotTitle}</h1>
      {emailConfigured() ? <ForgotForm t={t} lang={lang} /> : <p className="lede">{t.forgotText}</p>}
      <Link className="btn block" href={lang === "en" ? "/login?via=email&lang=en" : "/login?via=email"}>{t.backToLogin}</Link>
    </AuthShell>
  );
}
