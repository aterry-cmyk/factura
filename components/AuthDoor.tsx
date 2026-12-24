import Link from "next/link";
import { authText } from "@/lib/auth-text";
import type { Lang } from "@/lib/types";

/**
 * The front door, under the collage: the headline and the two ways in. The phone button signs in
 * or signs up (the number decides); the email link leads to the email screens. The website and
 * Android have no Apple button; that one lives in the iPhone app.
 */
export function AuthDoor({ lang, phoneHref, emailHref }: { lang: Lang; phoneHref: string; emailHref: string }) {
  const t = authText(lang);
  return (
    <div className="door" data-testid="auth-door">
      <h1 className="door-h"><span>{t.doorLine1}</span> <span className="sun">{t.doorLine2}</span></h1>
      <div className="door-ways">
        <Link className="btn primary block door-btn" href={phoneHref} data-testid="door-phone">
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="6.5" y="2.5" width="11" height="19" rx="2.8" /><path d="M10.5 18.2h3" />
          </svg>
          {t.withPhone}
        </Link>
        <Link className="door-email" href={emailHref} data-testid="door-email">{t.withEmail}</Link>
      </div>
      <p className="door-legal" data-testid="door-legal">
        {t.legalBefore} <Link href={lang === "en" ? "/terms?lang=en" : "/terms"}>{t.legalTerms}</Link> {t.legalAnd} <Link href={lang === "en" ? "/privacy?lang=en" : "/privacy"}>{t.legalLink}</Link>.
      </p>
    </div>
  );
}
