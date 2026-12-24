import { mkdirSync, writeFileSync } from "node:fs";
import { test, type Page } from "@playwright/test";
import { db, resetDb, signIn, skipIntro } from "./helpers";

// A layout audit of every main screen at four iPhone sizes: what runs off the side, what is too
// small to tap, how many type sizes and button heights a screen really uses. Runs only with
// UI_AUDIT=1; writes screenshots and report.json to test-results/ui-audit/.

test.skip(!process.env.UI_AUDIT, "set UI_AUDIT=1 to run the layout audit");
test.describe.configure({ mode: "serial" });
test.setTimeout(600_000);

const OUT = process.env.UI_AUDIT_OUT || "test-results/ui-audit";
const SIZES = [
  { tag: "se1-320", width: 320, height: 568 },
  { tag: "se3-375", width: 375, height: 667 },
  { tag: "i16-393", width: 393, height: 852 },
  { tag: "max-430", width: 430, height: 932 },
] as const;
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

type Finding = {
  screen: string; size: string; overflowPx: number;
  offside: { el: string; left: number; right: number }[];
  small: { el: string; w: number; h: number }[];
  clipped: { el: string; text: string }[];
  fontSizes: Record<string, number>;
  btnHeights: Record<string, number>;
  scrolls: boolean;
};
const report: Finding[] = [];

const call = (page: Page, url: string, method: string, data?: object) =>
  page.evaluate(async ([u, m, body]) => {
    const r = await fetch(u, { method: m, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, json: await r.json().catch(() => null) };
  }, [url, method, data] as const);

async function measure(page: Page, screen: string, size: string) {
  const f = await page.evaluate(() => {
    const vw = window.innerWidth;
    const name = (e: Element) => {
      const c = typeof e.className === "string" && e.className ? `.${e.className.trim().split(/\s+/).slice(0, 2).join(".")}` : "";
      const t = (e.getAttribute("aria-label") || (e as HTMLElement).innerText || "").trim().replace(/\s+/g, " ").slice(0, 28);
      return `${e.tagName.toLowerCase()}${c}${t ? ` "${t}"` : ""}`;
    };
    const visible = (e: Element) => {
      const r = e.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) return false;
      const s = getComputedStyle(e);
      return s.visibility !== "hidden" && s.display !== "none" && Number(s.opacity) > 0.05;
    };
    // Inside something that scrolls or clips sideways on purpose (a table strip, a chip row).
    const contained = (e: Element) => {
      for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) {
        const s = getComputedStyle(p);
        if (/(auto|scroll|hidden|clip)/.test(s.overflowX)) return true;
        if (s.position === "fixed") return false;
      }
      return false;
    };
    const all = [...document.querySelectorAll("body *")].filter(visible);
    const offside = all
      .filter((e) => { const r = e.getBoundingClientRect(); return (r.right > vw + 1.5 || r.left < -1.5) && !contained(e) && r.top < document.documentElement.scrollHeight; })
      .filter((e, _, arr) => !arr.some((o) => o !== e && o.contains(e)))
      .slice(0, 8)
      .map((e) => { const r = e.getBoundingClientRect(); return { el: name(e), left: Math.round(r.left), right: Math.round(r.right) }; });
    const taps = all.filter((e) => e.matches("a, button, [role=button], input:not([type=hidden]), select, textarea, summary, label.btn"));
    const small = taps
      .filter((e) => { const r = e.getBoundingClientRect(); return (r.width < 40 || r.height < 40) && !(e as HTMLInputElement).disabled; })
      .filter((e) => !(e.closest("p, li, td, label") && e.tagName === "A" && getComputedStyle(e).display.startsWith("inline")))
      .slice(0, 12)
      .map((e) => { const r = e.getBoundingClientRect(); return { el: name(e), w: Math.round(r.width), h: Math.round(r.height) }; });
    const clipped = all
      .filter((e) => {
        if (!e.matches("h1, h2, h3, button, a, .btn, label, p, span, strong, b")) return false;
        const s = getComputedStyle(e);
        if (!/(hidden|clip)/.test(s.overflowX) || s.textOverflow === "ellipsis") return false;
        return e.scrollWidth > e.clientWidth + 2 && (e as HTMLElement).innerText?.trim().length > 0;
      })
      .slice(0, 6)
      .map((e) => ({ el: name(e), text: ((e as HTMLElement).innerText || "").trim().slice(0, 40) }));
    const fontSizes: Record<string, number> = {};
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const p = n.parentElement;
      if (!p || !n.textContent?.trim() || !visible(p)) continue;
      const k = `${parseFloat(getComputedStyle(p).fontSize)}`;
      fontSizes[k] = (fontSizes[k] ?? 0) + 1;
    }
    const btnHeights: Record<string, number> = {};
    for (const b of all.filter((e) => e.matches(".btn, button"))) {
      const k = `${Math.round(b.getBoundingClientRect().height)}`;
      btnHeights[k] = (btnHeights[k] ?? 0) + 1;
    }
    const de = document.documentElement;
    return { overflowPx: Math.max(0, de.scrollWidth - vw), offside, small, clipped, fontSizes, btnHeights, scrolls: de.scrollHeight > window.innerHeight + 4 };
  });
  report.push({ screen, size, ...f });
}

async function shoot(page: Page, screen: string, size: string) {
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(350);
  await measure(page, screen, size);
  await page.screenshot({ path: `${OUT}/${size}--${screen}.png`, fullPage: false });
}

test("audit every screen at four iPhone sizes", async ({ browser }) => {
  mkdirSync(OUT, { recursive: true });

  // 1. Signed out, and the first-time setup questions.
  await resetDb({ onboarded: false });
  { const sql = db(); await sql`update platform set signups_open = true`; await sql.end(); }
  for (const s of SIZES) {
    const ctx = await browser.newContext({ viewport: { width: s.width, height: s.height }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: UA, locale: "es-US", baseURL: "http://127.0.0.1:3100" });
    const page = await ctx.newPage();
    await skipIntro(page);
    for (const [name, url] of [["login", "/login"], ["login-phone", "/login?via=phone"], ["login-email", "/login?via=email"], ["signup", "/signup"], ["forgot", "/forgot"]] as const) {
      await page.goto(url);
      await shoot(page, name, s.tag);
    }
    // The email sign-up questions (the door's "Continuar con correo").
    await page.goto("/signup?via=email");
    await page.getByTestId("lang-es").click().catch(() => {});
    await shoot(page, "signup-name", s.tag);
    await page.getByLabel("Tu nombre").fill("José Hernández").catch(() => {});
    await page.getByRole("button", { name: /^(Siguiente|Saltar)$/ }).click().catch(() => {});
    await shoot(page, "signup-birthday", s.tag);
    await signIn(page);
    await shoot(page, "setup-1", s.tag);
    await ctx.close();
  }

  // 2. Signed in, with a little real work in the account.
  await resetDb();
  let estimateId = ""; let invoiceId = ""; let projectId = ""; let token = "";
  for (const s of SIZES) {
    const ctx = await browser.newContext({ viewport: { width: s.width, height: s.height }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: UA, locale: "es-US", baseURL: "http://127.0.0.1:3100" });
    const page = await ctx.newPage();
    await signIn(page);
    if (!estimateId) {
      const doc = (kind: string, items: object[]) => call(page, "/api/documents", "POST", {
        kind, lang: "es", customer: { name: "María Fernanda Rodríguez-Castellanos", company: "Restaurante La Esquina del Sabor", email: "maria@example.com", phone: "3015550100" },
        business: { name: "Pintura y Remodelaciones Hernández LLC", phone: "301-555-0199" }, items,
        state: "MD", taxEnabled: false, taxRate: 0, dueDays: 15, reminderDays: 7, lateFee: { type: "none" }, paymentMethods: { cash: { enabled: true }, zelle: { enabled: true, handle: "jose@example.com" } },
      });
      const est = await doc("estimate", [{ description: "Remodelación completa de baño principal con azulejo porcelanato", quantity: 1, unitPriceCents: 2_500_000, source: "said" }, { description: "Azulejo", quantity: 120, unitPriceCents: 1_200, source: "said" }]);
      estimateId = est.json.id;
      await call(page, `/api/documents/${estimateId}/status`, "POST", { status: "sent" });
      const inv = await doc("invoice", [{ description: "Pintura interior, dos manos", quantity: 3, unitPriceCents: 45_000, source: "said" }]);
      invoiceId = inv.json.id; token = inv.json.token ?? inv.json.publicToken ?? "";
      await call(page, `/api/documents/${invoiceId}/status`, "POST", { status: "sent" });
      const proj = await call(page, "/api/projects", "POST", {
        name: "Remodelación de baño", description: "Baño principal completo", customer: { name: "Ana López", company: "", email: "ana@example.com", phone: "3015550100" },
        totalCents: 2_500_000, lang: "es", estimateId: null, planSource: "template",
        plan: [{ name: "Anticipo", sharePercent: 10, days: 1, steps: ["Estimado aceptado"] }, { name: "Trabajo principal", sharePercent: 70, days: 7, steps: ["Plomería", "Azulejo"] }, { name: "Entrega final", sharePercent: 20, days: 1, steps: ["Recorrido final"] }],
      });
      projectId = proj.json.id;
      if (!token) { const sql = db(); const [r] = await sql`select public_token from documents where id = ${invoiceId}`.catch(() => [null]); token = r?.public_token ?? ""; await sql.end(); }
    }
    const shots: [string, string][] = [
      ["home", "/"], ["invoices", "/documents"], ["estimates", "/documents?kind=estimate"], ["document", `/documents/${invoiceId}`],
      ["projects", "/projects"], ["project", `/projects/${projectId}`], ["project-money", `/projects/${projectId}?tab=dinero`], ["more", "/more"],
      ["clients", "/clients"], ["prices", "/prices"], ["estimator", "/estimator"], ["settings", "/settings"], ["account", "/account"],
    ];
    if (token) shots.push(["client-invoice", `/i/${token}`]);
    for (const [name, url] of shots) {
      await page.goto(url);
      await shoot(page, name, s.tag);
    }
    // The home page mid-task: typed words, then the review; and the full-screen voice mode.
    await page.goto("/");
    const box = page.getByRole("textbox").first();
    await box.fill("Factura para María por pintar la sala, 450 dólares").catch(() => {});
    await shoot(page, "home-typed", s.tag);
    await page.goto("/");
    await page.locator(".ch-talk, [data-testid=talk], .rail-mic").first().click().catch(() => {});
    await shoot(page, "voice-mode", s.tag);
    await page.goto(`/projects/${projectId}`);
    await page.getByTestId("loro-fab").click({ force: true }).catch(() => {});
    await shoot(page, "loro-chat", s.tag);
    await page.goto("/");
    await page.getByTestId("open-drawer").click().catch(() => {});
    await shoot(page, "drawer", s.tag);
    await ctx.close();
  }
  writeFileSync(`${OUT}/report.json`, JSON.stringify(report, null, 1));
});
