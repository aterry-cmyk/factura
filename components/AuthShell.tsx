import Link from "next/link";
import { AuthCollage } from "@/components/AuthCollage";
import type { Lang } from "@/lib/types";

/**
 * The frame for every screen before sign-in. On a computer: the form on the left and the moving
 * collage on the right. On a phone: the front door (`door`) has the collage on top and the
 * headline and buttons under it; every other screen is just its form, so the keyboard has room.
 * The language switch keeps the rest of the address.
 */
export function AuthShell({
  lang, path, query = {}, children, door = false,
}: {
  lang: Lang; path: string; query?: Record<string, string>; children: React.ReactNode; door?: boolean;
}) {
  const other = lang === "es" ? "en" : "es";
  const params = new URLSearchParams({ ...query, ...(other === "en" ? { lang: "en" } : {}) }).toString();
  return (
    <main className={`auth${door ? " is-door" : ""}`}>
      <section className="auth-form">
        <div className="auth-top">
          <Link href={lang === "en" ? "/login?lang=en" : "/login"} className="brand" aria-label="Loro AI">
            <img src="/brand/loro-icon.svg" alt="" width={34} height={34} /> Loro AI
          </Link>
          <Link className="btn small ghost" href={`${path}${params ? `?${params}` : ""}`} hrefLang={other}>
            {other === "en" ? "English" : "Español"}
          </Link>
        </div>
        <div className="auth-body">{children}</div>
      </section>
      <aside className="auth-art">
        <AuthCollage lang={lang} />
      </aside>
    </main>
  );
}
