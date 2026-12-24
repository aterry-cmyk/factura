import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthDoor } from "@/components/AuthDoor";
import { AuthShell } from "@/components/AuthShell";
import { LoginForm } from "@/components/AuthForms";
import { DemoEnter } from "@/components/DemoEnter";
import { PhoneSignIn } from "@/components/PhoneSignIn";
import { isDemo } from "@/lib/demo";
import { signupsOpen, unclaimedAccount } from "@/lib/accounts";
import { authText, langParam } from "@/lib/auth-text";
import { getCtx } from "@/lib/session";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Entrar" };

/**
 * Signing in. The front door offers the phone (a texted code) or the email; `?via=phone` and
 * `?via=email` are those two paths, as addresses, so the browser's Back button returns to the door.
 */
export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (await getCtx()) redirect("/");
  const sp = await searchParams;
  const lang = langParam(sp.lang);
  const t = authText(lang);
  const q = lang === "en" ? "?lang=en" : "";
  const and = lang === "en" ? "&lang=en" : "";
  if (isDemo()) {
    return (
      <AuthShell lang={lang} path="/login">
        <DemoEnter lang={lang} />
      </AuthShell>
    );
  }
  if (sp.via === "phone") {
    return (
      <AuthShell lang={lang} path="/login" query={{ via: "phone" }}>
        <PhoneSignIn lang={lang} signupsOpen={await signupsOpen()} doorHref={`/login${q}`} />
      </AuthShell>
    );
  }
  if (sp.via === "email") {
    const claimable = Boolean(process.env.OWNER_PASSWORD) && (await unclaimedAccount()) !== null;
    return (
      <AuthShell lang={lang} path="/login" query={{ via: "email" }}>
        <div className="wz-top"><Link className="wz-back" href={`/login${q}`}>← {t.back}</Link></div>
        <h1>{t.welcomeBack}</h1>
        <p className="lede">{t.loginIntro}</p>
        {claimable && (
          <div className="banner">
            <span>{t.claimBanner}</span>
            <Link href={`/claim${q}`} className="btn small secondary">{t.claimLink}</Link>
          </div>
        )}
        <LoginForm t={t} lang={lang} />
        <p className="alt">{t.noAccount} <Link href={`/signup?via=email${and}`}>{t.createAccount}</Link></p>
      </AuthShell>
    );
  }
  return (
    <AuthShell lang={lang} path="/login" door>
      <AuthDoor lang={lang} phoneHref={`/login?via=phone${and}`} emailHref={`/login?via=email${and}`} />
    </AuthShell>
  );
}
