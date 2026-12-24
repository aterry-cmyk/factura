import Link from "next/link";
import type { Lang } from "@/lib/types";

export type AdminTab = "accounts" | "support" | "quality" | "activity" | "waitlist" | "help";

export function AdminNav({ lang, current }: { lang: Lang; current: AdminTab }) {
  const es = lang === "es";
  const tabs: [AdminTab, string, string][] = [
    ["accounts", "/admin", es ? "Cuentas y cobros" : "Accounts and billing"],
    ["support", "/admin/support", es ? "Soporte" : "Support"],
    ["quality", "/admin/quality", es ? "Calidad de IA" : "AI quality"],
    ["activity", "/admin/activity", es ? "Actividad" : "Activity"],
    ["waitlist", "/admin/waitlist", es ? "Lista de espera" : "Waitlist"],
    ["help", "/admin/help", es ? "Piden ayuda" : "Asked for help"],
  ];
  return (
    <nav className="chips" aria-label="Admin" style={{ margin: "4px 0 16px" }}>
      {tabs.map(([key, href, label]) => (
        <Link key={key} href={href} className="chip" aria-pressed={current === key} data-testid={`admin-tab-${key}`}>{label}</Link>
      ))}
    </nav>
  );
}
