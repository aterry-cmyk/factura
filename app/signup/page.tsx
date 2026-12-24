import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthDoor } from "@/components/AuthDoor";
import { AuthShell } from "@/components/AuthShell";
import { PhoneSignIn } from "@/components/PhoneSignIn";
import { SignupWizard } from "@/components/SignupWizard";
import { inviteEmail, signupsOpen } from "@/lib/accounts";
import { authText, langParam, SITE_URL } from "@/lib/auth-text";
import { getCtx } from "@/lib/session";
import { teamInvite } from "@/lib/team";
import { isDemo } from "@/lib/demo";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Crear cuenta" };

/**
 * Signing up. With sign-ups open it starts at the same front door as /login (phone or email).
 * An invitation is made for one email, so an invited person goes straight to the email questions.
 * Closed and uninvited: the waiting list.
 */
export default async function SignupPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (isDemo()) redirect("/login");
  if (await getCtx()) redirect("/");
  const sp = await searchParams;
  const lang = langParam(sp.lang);
  const t = authText(lang);
  const q = lang === "en" ? "?lang=en" : "";
  const and = lang === "en" ? "&lang=en" : "";
  const invite = typeof sp.invite === "string" ? sp.invite : undefined;
  const team = await teamInvite(invite);
  const invited = team ? team.email : await inviteEmail(invite);
  const open = await signupsOpen();
  if (open && !invited && sp.via === "phone") {
    return (
      <AuthShell lang={lang} path="/signup" query={{ via: "phone" }}>
        <PhoneSignIn lang={lang} signupsOpen doorHref={`/signup${q}`} />
      </AuthShell>
    );
  }
  if (open && !invited && sp.via !== "email") {
    return (
      <AuthShell lang={lang} path="/signup" door>
        <AuthDoor lang={lang} phoneHref={`/signup?via=phone${and}`} emailHref={`/signup?via=email${and}`} />
      </AuthShell>
    );
  }
  return (
    <AuthShell lang={lang} path="/signup" query={{ ...(invite ? { invite } : {}), ...(sp.via === "email" ? { via: "email" } : {}) }}>
      {invited || open ? (
        <SignupWizard initialLang={lang} invite={invited ? invite : undefined} invitedEmail={invited ?? undefined} team={team ? team.business || "Loro" : undefined}
          doorHref={invited ? undefined : `/signup${q}`} />
      ) : (
        <>
          <h1>{t.inviteOnlyTitle}</h1>
          <p className="lede">{invite ? t.errors.link_invalid : t.inviteOnlyText}</p>
          <a className="btn primary block" href={`${SITE_URL}/#lista`}>{t.joinWaitlist}</a>
        </>
      )}
      {/* From the email questions: the email sign-in. From the waiting list: the front door, since a phone signs in too. */}
      <p className="alt">{t.haveAccount} <Link href={invited || open ? `/login?via=email${and}` : `/login${q}`}>{t.signIn}</Link></p>
    </AuthShell>
  );
}
