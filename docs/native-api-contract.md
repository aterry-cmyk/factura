# Loro AI — HTTP API contract for a native (SwiftUI) client

Taken from the code on 2026-12-23 (Next.js 16 app in `~/factura`). Nothing here is guessed; where the app has no endpoint, it says so.
Every path is relative to the app's base URL. The current Capacitor wrapper (`mobile/capacitor.config.json`) loads `https://factura-eight.vercel.app`, app id `com.loroai.app`.

## 0. Conventions

- Bodies are JSON (`Content-Type: application/json`) unless marked **multipart**. A body that isn't valid JSON is read as `null` (`readJson`), which usually ends in a 400/401 code, not a 500.
- **Money is whole cents everywhere** (`unitPriceCents`, `totalCents`, …). `taxRate`, `percent`, `markupPercent` are percents (e.g. `6` = 6%). Fees are basis points (`cardFeeBps`).
- Dates: `issueDate`/`dueDate` are `YYYY-MM-DD` (UTC day). Timestamps (`sentAt`, `paidAt`, `createdAt`…) are ISO 8601.
- Phones are stored `+1XXXXXXXXXX` (US only). Send 10 digits, or 11 starting with 1, in any formatting; anything else is invalid; empty is allowed.
- Ids are UUIDs (36 chars). Document numbers: `F-0001` (invoice), `P-0001` (estimate).
- **Error shape**: `{ "error": "<code>" }` with a status code. Validation failures add `errors: string[]`, each `"field.path: English message"` (see 10.3 for the Spanish mapping). Raw exception text never reaches the client.
- **Plan blocks**: any route that makes a document or calls the AI can answer **402** `{ "error": Block }`, `Block = "suspended" | "trial_over" | "limit_documents" | "limit_ai" | "demo_ai"`. User-facing text: `blockMessage(code, lang)` in `lib/plans.ts` (copied in 10.4).
- **Not configured**: **501** with `ai_setup`, `ai_key`, `voice_setup`, `listen_setup`, `transcribe_setup`, `email_setup`, `whatsapp_setup`, or `setup` (send). The app never fakes a result.
- `owner_only` **403**: the caller is a team member (`role: "member"`) on an owner-only route.

## 1. Auth mechanics

Files: `lib/auth.ts`, `lib/session.ts`, `lib/http.ts`, `proxy.ts` (Next 16's middleware).

- **One cookie**: `loro_session=<token>; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000` (30 days), plus `; Secure` in production. The token is 32 random bytes in base64url = exactly **43 chars** (`/^[A-Za-z0-9_-]{43}$/`). The database stores only its SHA-256 (`sessions.id`). Not sliding: expiry is fixed at creation (`expires_at = now() + 30 days`); only `last_seen_at` is refreshed.
- **No bearer/header auth exists.** The cookie is the only credential. A native client must keep `Set-Cookie` from login/signup/reset/claim and send `Cookie: loro_session=…` (URLSession's cookie storage does this; `HttpOnly` doesn't matter outside a browser).
- **No Origin / Referer / CSRF check anywhere** (grep of `app/`, `lib/`, `proxy.ts`). A non-browser client trips nothing. No CORS headers are set either (irrelevant to native).
- `proxy.ts` runs first: for a path not in the public list, if the cookie doesn't *look* like a token → `/api/*` gets **401** `{ "error": "signed_out" }`; pages get a **redirect to `/login`**. Public: `/login /signup /claim /reset /forgot /privacy /support`, `/api/(login|signup|claim|reset|forgot)`, `/api/demo/start`, `/i/*`, `/p/*`, `/api/cron/*`, webhooks, `/api/whatsapp/(say|pdf)/<token>`, `/brand/*`.
- `routeCtx()` (every route): reads the cookie, looks the session up (`lookupSession`), returns `Ctx` or **401** `{ "error": "signed_out" }` (expired/deleted session). `routeCtx({admin:true})` answers 404 `not_found` to non-admins. Pages use `pageCtx()` → redirect to `/login`.

```ts
export interface Ctx {
  sessionId: string; userId: string; email: string; name: string; isAdmin: boolean;
  accountId: string; accountName: string; role: "owner" | "member";
  plan: PlanId; status: AccountStatus; trialEndsAt: string;
  tourDone: boolean; whatsappWanted: boolean;
}
export type PlanId = "trial" | "free" | "invoicing" | "crm" | "comped";
export type AccountStatus = "active" | "suspended";
export const headerUser = (ctx: Ctx) => ({ name: ctx.name, email: ctx.email, isAdmin: ctx.isAdmin, business: ctx.accountName });
```

- A person signs into one account: the first membership, owners first (`homeAccount`). No account switcher.
- **Rate limits** (table `auth_attempts`; IP = first `x-forwarded-for` value):
  - login: 8 failures / 15 min per email, 24 / 15 min per IP → 429 `too_many`; every failure also waits 400 ms. A success clears the email's count.
  - signup: 5 per IP per hour → 429 `too_many`.
  - forgot: 3 per email / hour, 10 per IP / hour; over the limit still answers `{ok:true}`.
  - claim: 8 wrong owner passwords / 15 min per IP.
  - No general API rate limit; AI/document volume is limited per plan per UTC month (402).
- **"Who am I": there is no endpoint.** Nothing returns name/account/lang/onboarded/plan/isAdmin as JSON. Pages get it server-side: `app/page.tsx` calls `pageCtx()` + `getSettings(ctx.accountId)` and passes `headerUser(ctx)`, `settings` (whole `Settings`), `ctx.tourDone`, `ctx.plan`, `ctx.whatsappWanted`, `aiConfigured()`, `speechConfigured()`, `transcribeConfigured()`, `getWip(...)`. A new `GET /api/me` should wrap exactly: `routeCtx()` → `Ctx` (drop `sessionId`), `getSettings(accountId)` (`lib/store.ts`), `aiConfigured()` (`lib/ai/config.ts`), `speechConfigured()` / `speechProvider()` (`lib/speech.ts`), `transcribeConfigured()` (`lib/transcribe.ts`), `azureConfigured()` (`lib/azure-speech.ts`), `monthUsage(accountId)` + `PLANS[plan]` + `trialDaysLeft(trialEndsAt)` (account page), `isDemo()`.
- Partial substitutes that exist today: `GET /api/wip` (proves the session works; 401 if not), `GET /api/loro?path=/` (`ready` = AI configured), `GET /api/voices` (501 = no cloud voice), `GET /api/whatsapp/link`.

## 2. Sign in, sign up, passwords

All five set the session cookie on success and return `{ "ok": true }` (no user data in the body).

### POST /api/login
Body `{ email: string, password: string }` (both required). Email is trimmed + lowercased.
200 `{ok:true}` + `Set-Cookie`. Errors: 401 `wrong_login` (also for missing fields / a user with no account), 429 `too_many`, 500 `login_failed`.

### POST /api/logout
No body. Deletes the session, clears the cookie. Always 200 `{ok:true}`. (The web app first calls `DELETE /api/push/register {token}`.)

### POST /api/signup
```ts
{ name: string,            // required, ≤120, whitespace collapsed
  email: string,           // required
  password: string,        // required: ≥8, ≤200, at least one letter and one digit
  lang?: "es" | "en",      // anything but "en" → "es"
  invite?: string,         // 43-char token from /signup?invite=… (platform invite or team invite)
  profile?: {              // sent by the step-by-step wizard; optional for the server
    birthday: string | null,   // "YYYY-MM-DD", real date, ≥1900-01-01, at least 16 years old; null/"" = skipped
    phone: string,             // REQUIRED when profile is sent: US 10/11 digits
    company: string,           // required unless joining a team; ≤120
    plan: "free" | "invoicing" | "crm",  // required unless joining a team (then forced "free")
    whatsapp: boolean          // true only if === true
  } }
```
200 `{ok:true}` + cookie; a welcome email is sent afterwards. Errors (400 unless noted): `invalid_email`, `name_missing`, `password_short`, `password_weak`, `password_long`, `birthday_invalid`, `phone_invalid`, `company_missing`, `plan_invalid`, 403 `invite_needed` (sign-ups closed and no valid invite for this email, or a team invite for another email), 409 `email_taken`, 429 `too_many`, 500 `signup_failed`.
Server effects: new business → `accounts.plan = "free"` if the profile says free, else `"trial"` (14 days; the wanted paid plan is kept as `requested_plan`); a `settings` row is created with `owner_name`, `email`, `lang`, `business_name = company`, `phone`; `onboarded = false`. Team invite → joins the inviter's account as `member`, no new business.
Whether sign-up is open is **not exposed by any API**: `app/signup/page.tsx` calls `signupsOpen()`, `inviteEmail(invite)`, `teamInvite(invite)` server-side and renders the wizard or "invite only" (`inviteOnlyTitle`/`inviteOnlyText`, link to `${SITE_URL}/#lista`). A native client learns it only from a 403 `invite_needed`.

**`components/SignupWizard.tsx`** — one question per screen, nothing saved until the last step. Steps: `lang, name, birthday, company, phone, account, plan, whatsapp` (team invite: `lang, name, birthday, phone, account, whatsapp`). Header shows `n / total`, "← Atrás / Back".

| Step | Question (es · en) | Help | Field / rule to continue |
|---|---|---|---|
| lang | `¿En qué idioma? · Which language?` (one bilingual line) | — | buttons 🇲🇽 Español / 🇺🇸 English; choosing advances |
| name | ¿Cómo te llamas? · What's your name? | Así te saluda Loro. · So Loro can greet you. | label "Tu nombre/Your name", placeholder "Juan Hernández/John Smith"; >1 char |
| birthday | ¿Cuándo es tu cumpleaños? · When's your birthday? | Loro te felicita ese día. Si prefieres, sáltalo. · Loro wishes you a happy birthday. Skip it if you'd rather. | date (min 1900-01-01, max 2010-12-31); button "Saltar/Skip" when empty |
| company | ¿Cómo se llama tu negocio? · What's your business called? | Sale en tus facturas. · It goes on your invoices. | "Negocio/Business", placeholder "Pintura Hernández LLC / Smith Painting LLC"; non-empty |
| phone | Tu número de celular · Your cell number | Para que tus clientes y Loro te encuentren. · So your clients and Loro can reach you. | "Celular/Cell", placeholder "(703) 555-0123"; 10 digits or 11 starting with 1 |
| account | Tu email y una contraseña · Your email and a password | Con esto entras a Loro. · This is how you sign in. | email (read-only when invited) + password (≥8 to continue; hint "Mínimo 8 caracteres, con letras y números." / "At least 8 characters, with letters and numbers.") |
| plan | Escoge tu plan · Choose your plan | Puedes cambiarlo cuando quieras. · You can change it any time. | default `invoicing` ("Más popular/Most popular"); see plans below |
| whatsapp | ¿Loro por WhatsApp? · Loro on WhatsApp? | Mándale una nota de voz a Loro y te devuelve la factura lista. Nada le llega a tu cliente sin que digas «Enviar». Lo conectas después en Ajustes. · Send Loro a voice note and get the invoice back, ready. Nothing reaches your client until you say "Send". You connect it afterwards in Settings. | "Sí, quiero Loro en WhatsApp / Yes, I want Loro on WhatsApp" → `finish(true)`; "Ahora no / Not now" → `finish(false)` |

Plans shown (`PLANS` in `lib/plans.ts`): free "Gratis/Free" $0 ("para empezar/to start"): 5 facturas o estimados al mes · Voz y WhatsApp · 1 usuario; invoicing "Loro Invoicing" $49 ("al mes/a month"): Facturas y estimados sin límite · Cobros en línea y recordatorios · 1 usuario; crm "Loro CRM" $250: Todo lo de Invoicing · Proyectos, órdenes de cambio y gastos · Hasta 10 usuarios. Paid plans show: "Empiezas con 14 días gratis. El equipo de Loro activa tu plan; el pago con tarjeta todavía no está en la app." / "You start with 14 free days. The Loro team switches your plan on; card payments aren't in the app yet."
Final call: `POST /api/signup` with `{ name, email, password, invite, lang, profile: { birthday: v.birthday || null, phone, company, plan: team ? "free" : plan, whatsapp } }`; on 200 the browser goes to `/welcome`. On error the wizard jumps to the step that owns the code (`name_missing→name, birthday_invalid→birthday, company_missing→company, phone_invalid→phone, invalid_email|email_taken|password_*→account, plan_invalid→plan`). Busy label: "Creando tu cuenta… / Creating your account…".
(`AuthForms.SignupForm` is an older one-screen form posting `{ name, email, password, invite, lang }` with no `profile`.)

### POST /api/forgot
Body `{ email: string, lang?: "es"|"en" }`. 200 `{ok:true}` whether or not the account exists (emails `<base>/reset?token=<43 chars>`, valid 48 h, one use). 501 `{ "error": "email_setup" }` when email isn't configured.

### POST /api/reset
Body `{ token: string, password: string }`. 200 `{ok:true}` + cookie; **every other session of that user is deleted**. Errors: 410 `link_invalid`, 400 `password_short|password_weak|password_long`, 500 `reset_failed`. The link opens a web page (`/reset?token=`); there is no JSON endpoint to check a token before use (`resetTarget()` in `lib/accounts.ts` does it for the page).

### POST /api/claim
One-time takeover of pre-accounts data. Body `{ ownerPassword, name, email, password }`. 200 `{ok:true}` + cookie. Errors: 404 `nothing_to_claim`, 401 `wrong_password`, 429 `too_many`, 409 `email_taken`, 400 `invalid_email|name_missing|password_*`, 500 `claim_failed`. Not needed by a new native client.

### Login screen strings (`lib/auth-text.ts`, `authText(lang)`)
`welcomeBack` ¡Hola de nuevo! / Welcome back! · `loginIntro` Entra para hacer tus facturas con la voz. / Sign in to make your invoices by voice. · `email` Tu email / Your email · `password` Contraseña / Password · `showPassword`/`hidePassword` Mostrar·Ocultar / Show·Hide · `signIn` Entrar / Sign in · `signingIn` Entrando… / Signing in… · `forgot` ¿Olvidaste tu contraseña? / Forgot your password? · `noAccount` ¿Todavía no tienes cuenta? / Don't have an account yet? · `createAccount` Crear cuenta / Create account · `haveAccount` ¿Ya tienes cuenta? / Already have an account? · `forgotAsk` Escribe el email con el que entras y te mandamos un enlace para poner una contraseña nueva. / Type the email you sign in with and we'll send you a link to set a new password. · `forgotSend` Mandarme el enlace / Send me the link · `forgotSent` Listo. Si ese email tiene cuenta en Loro, te llegó un enlace. Revisa también el correo no deseado. Dura 48 horas. / Done. If that email has a Loro account, a link is on its way. Check your spam folder too. It lasts 48 hours.
Error texts (`errorText(t, code)`, unknown → `generic`):

| code | es | en |
|---|---|---|
| wrong_login | El email o la contraseña no coinciden. | That email and password don't match. |
| too_many | Demasiados intentos. Espera 15 minutos y vuelve a intentar. | Too many tries. Wait 15 minutes and try again. |
| invalid_email | Revisa el email: parece que le falta algo. | Check the email: something seems to be missing. |
| password_short | La contraseña necesita al menos 8 caracteres. | The password needs at least 8 characters. |
| password_weak | Usa letras y números en la contraseña. | Use letters and numbers in the password. |
| password_long | La contraseña es demasiado larga. | That password is too long. |
| name_missing | Escribe tu nombre. | Type your name. |
| email_taken | Ya existe una cuenta con ese email. Entra con tu contraseña. | There's already an account with that email. Sign in with your password. |
| invite_needed | Necesitas una invitación para crear tu cuenta. | You need an invitation to create an account. |
| link_invalid | Este enlace ya no sirve. Pide uno nuevo. | This link no longer works. Ask for a new one. |
| wrong_password | La contraseña no es correcta. | That password isn't right. |
| birthday_invalid | Revisa la fecha de tu cumpleaños. | Check your birthday. |
| phone_invalid | Escribe tu celular de 10 dígitos. | Enter your 10-digit cell number. |
| company_missing | Escribe el nombre de tu negocio. | Enter your business name. |
| plan_invalid | Escoge un plan. | Choose a plan. |
| generic | Algo falló de nuestro lado. Intenta otra vez en un momento. | Something failed on our side. Try again in a moment. |

## 3. Setup (onboarding) — `/welcome`

Home redirects to `/welcome` while `settings.onboarded` is false. The page gives the wizard `defaults = getSettings(accountId)`, `ownerName = ctx.name`, `hadLogo = settings.hasLogo` (server-rendered; no JSON endpoint for these defaults).

### POST /api/setup (owner only)
All answers at once; can be re-sent later. Sets `onboarded = true` and renames the account to `business.name`.
```ts
{ business: { name: string /*required ≤120*/, ownerName: string, phone: string /*US or ""*/, email: string /*valid or ""*/, address: string /*≤300*/, website: string /*≤200*/ },
  legalEntity: "llc" | "corp" | "sole" | "none" | null,
  hasEin: boolean | null,
  trade: "" | "painting"|"remodeling"|"roofing"|"landscaping"|"cleaning"|"plumbing"|"electrical"|"flooring"|"drywall"|"hvac"|"concrete"|"other",
  state: string,          // required: a US_STATES code (lib/i18n.ts)
  taxRate: number,        // must be a JSON number, 0..30 (0 = no sales tax → taxEnabled false)
  dueDays: 0 | 7 | 15 | 30,          // number
  reminderDays: 0 | 3 | 7 | 14 | 30, // number
  paymentMethods: PaymentMethods,    // at least one enabled, with its detail (section 10)
  country: "US"|"MX"|"PR"|"DO"|"CU"|"GT"|"SV"|"HN"|"NI"|"CO"|"VE"|"EC"|"PE"|"AR",
  voiceGender: "female" | "male",
  lang: "es" | "en" }
```
200 `{ok:true}`. Errors: 400 `{ error:"invalid", errors:[…] }`, 403 `owner_only`, 500 `save_failed`. Note `taxRate`, `dueDays`, `reminderDays` must be numbers here (strings fail), unlike `/api/documents`.
`stepOfError(error)` maps a field to the wizard step: `business.name|trade`→1, `business.website|legalEntity|hasEin`→2, other `business.*`→3, `state|taxRate`→4, `payment*|dueDays|reminderDays`→5, else 6.

### Steps (`components/SetupWizard.tsx`, texts in `lib/setup-text.ts`, keys shown as `key`)
Progress label `step(n, 7)` = "Paso n de 7 / Step n of 7"; buttons `back` Atrás/Back, `next` Siguiente/Next, `skip` Saltar/Skip.

| # | Loro says (key: es · en) | Fields | Can continue when |
|---|---|---|---|
| 0 | `hello(first name)`: ¡Hola, {n}! Soy Loro. · Hi, {n}! I'm Loro. — `helloText`: Te hago unas preguntas rápidas para que tus facturas salgan con tus datos. Son unos 2 minutos, y todo se puede cambiar después en Ajustes. · A few quick questions so your invoices go out with your details. About 2 minutes, and you can change everything later in Settings. | language chips Español/English; button `start` Empezar / Let's go | always |
| 1 | `bizQ` ¿Cómo se llama tu negocio? · What's your business called? — `bizHint` Así sale arriba en tus facturas. · That's what goes at the top of your invoices. | `bizLabel` business name (placeholder Pintura Hernández / Smith Painting), `yourNameLabel` owner name, `tradeQ` ¿A qué te dedicas? · What kind of work do you do? (`tradeHint` Así sé cómo escribir tus trabajos. · So I know how to write up your jobs.) — trade chips, tap again to clear | name non-empty |
| 2 | `regQ` ¿Tu negocio está registrado? · Is your business registered? — `regHint` Si no, no pasa nada: puedes hacer facturas igual. · If not, that's fine: you can still make invoices. | `regLlc` Sí, es una LLC / `regCorp` Sí, es una corporación (Inc.) / `regSole` A mi nombre (sole proprietor) / `regNone` Todavía no; `einQ` ¿Tienes número EIN del IRS? (`einHint`) Sí/No; `siteQ` ¿Tienes página web? Sí/No → `siteUrl` field | all three answered; website non-empty if "yes" |
| 3 | `contactQ` ¿Cómo te contactan tus clientes? · How do customers reach you? — `contactHint` Esto sale en tus facturas. Solo el teléfono y el email son importantes. | `phone`, `email`, `address` (optional) — `phoneBad` Escribe un teléfono de 10 dígitos. / `emailBad` Revisa el email. | phone empty or 10/11 digits; email empty or valid |
| 4 | `whereQ` ¿En qué estado trabajas? · Which state do you work in? | state picker (`pickState`); `taxQ` ¿Cobras impuesto sobre la venta? · Do you charge sales tax? (`taxHint` Muchos contratistas no lo cobran en la mano de obra. Si no sabes, pon «No»; lo puedes cambiar en cada factura.) No/Sí → `taxRate` % | state chosen; if tax on, 0 < rate ≤ 30 |
| 5 | `payQ` ¿Cómo te pagan? · How do you get paid? — `payHint` Escoge todas las que uses. Salen en la factura para que tu cliente sepa cómo pagarte. | checkboxes check (payable to, default = business name), zelle (handle, default = phone's last 10 digits), venmo, cash (default on), bank (details), card (https link), other (text); `dueQ` ¿Cuándo vence la factura? chips 0→`dueNow` Al recibirla/On receipt, 7/15/30→`dueDays(n)` "n días/days" (default 15); `remindQ` Si no te pagan, ¿cada cuánto le recuerdo? chips 0→`remindNever` No recordar, else `remindEvery(n)` Cada n días | ≥1 method and each chosen one filled (card link must match `^https://\S+$`); else `payNeedOne` |
| 6 | `voiceQ` ¿Cómo quieres que te hable? · How should I talk to you? — `voiceHint` Escoge tu país y te hablo con su acento. | `country` picker (names from `COUNTRIES`), `woman` Voz de mujer / `man` Voz de hombre, `appLang` | always; button `saveAndGo` Guardar/Save (`saving` Guardando…) → **POST /api/setup** |
| 7 | `logoQ` ¿Tienes un logo? · Do you have a logo? — `logoHint` Sale arriba en tus facturas. PNG o JPG, hasta 1 MB. Si no tienes, no pasa nada. | `logoPick` Subir mi logo / `logoChange` Cambiar logo → **POST /api/settings/logo**; errors `logoTooBig`, `logoBadType`, `logoFailed` | Skip always; Next once a logo exists |
| 8 | `helpTitle` Te podemos ayudar · We can help — `helpText` Muchos contratistas empiezan así. Si quieres, el equipo de Loro te ayuda: | shown only if `hasSite === false` (offer website: `helpSite`, `helpSiteText`, `helpSitePrice` "$300") or `hasEin === false \|\| legalEntity === "none"` (offer EIN: `helpEin`, `helpEinNoLlc`/`helpEinOnly` + `helpEinNote`, `helpEinPrice`); button `helpYes` Sí, me interesa → **POST /api/business-help**; then `helpAsked` ✓ Listo, te llamamos pronto / `helpFailed` | `helpContinue` Seguir/Continue |
| 9 | `doneTitle` ¡Listo! Ya estoy anotado. · All set! Got it all down. — `doneText` Ahora dime tu primera factura. Por ejemplo: «Factura para Juan, pintar la cocina, 2,200». | `firstInvoice` Hacer mi primera factura → Home | — |

Final payload as the wizard builds it: `{ business: { name, ownerName: owner, phone, email, address, website: hasSite ? website : "" }, legalEntity, hasEin, trade, state, taxRate: charges ? Number(taxRate) : 0, dueDays, reminderDays, paymentMethods: payment, country, voiceGender: gender, lang }`. On 400 it shows `errorText(e, lang)` for each error and jumps to the lowest `stepOfError`. Save failure text: `saveFailed` No se pudo guardar. Revisa tus datos e intenta otra vez.

### /api/settings/logo
- `GET` → the logo bytes (`Content-Type: image/png|image/jpeg`, `Cache-Control: no-store`); 404 `not_found` when none.
- `POST` (owner only) **multipart**, field **`logo`** (file). ≤ 1,000,000 bytes; PNG or JPEG checked by magic bytes. 200 `{ok:true}`. Errors 400 `no_file`, `too_big`, `bad_type`; 403 `owner_only`.
- `DELETE` (owner only) → `{ok:true}`.

### POST /api/business-help
Body `{ wants: "website" | "ein" }`. 200 `{ ok: true, already: boolean }` (`already` = an open request of that kind existed). 400 `bad_wants`. Not owner-only.

## 4. Settings, voices, account

### /api/settings — POST only (there is **no GET**)
Body: any subset of
```ts
{ lang?: "es" | "en",
  country?: string /*COUNTRIES code*/, voiceOn?: boolean, voiceGender?: "female" | "male",
  voiceName?: string | null,           // a name from VOICE_CHOICES / OPENAI_CHOICES; null = default
  pricing?: { markupPercent: number /*0..300*/, contingencyPercent: number /*0..100*/ },   // owner
  fees?: { achFeeBps: int /*0..1000*/, achFeeCapCents: int /*0..10_000_000*/, cardFeeBps: int /*0..1000*/ }, // owner
  business?: Business }                 // owner; validateBusiness rules (name required)
```
200 `{ok:true}`. Any key outside `lang, country, voiceOn, voiceGender, voiceName` requires the owner (403 `owner_only`). 400 `invalid` (bad country/voice/boolean, or null body); 400 `{error:"invalid", errors}` for pricing/fees/business. Quirks: an invalid `lang` is silently ignored; `lang` is saved before the other fields are validated. `taxEnabled/taxRate/state/dueDays/reminderDays/lateFee/paymentMethods` cannot be changed here: they change through `/api/setup` or as a side effect of creating a document (`saveDefaults`).
Related: `POST /api/settings/burden` (owner; labor burden percents, `validateBurden` in `lib/costs.ts`).

### GET /api/voices
200 `{ voices: VoiceChoice[], current: string }` — the voices for the account's language from the active provider (OpenAI if configured, else Azure, filtered to what the Azure region has). 501 `voice_setup` when no cloud voice.
```ts
export interface VoiceChoice { name: string; locale: string; label: string; gender: "female" | "male"; hd: boolean; es: string; en: string; provider?: "azure" | "openai" }
```
OpenAI names look like `openai:cedar:us`, `openai:marin:local`, `openai:cedar:en`; Azure like `es-US-AlonsoNeural`. Default Spanish voice with OpenAI: `openai:cedar:us`.

### /api/account
- `PATCH /api/account` `{ name: string }` → `{ok:true}`; 400 `name_missing`.
- `DELETE /api/account` `{ password: string, confirm: "ELIMINAR" | "DELETE" }` (case-insensitive, trimmed) → `{ ok: true, wholeBusiness: boolean }` + cleared cookie. An owner deletes the whole business and its members' sign-ins; a member only their own. 400 `confirm_needed`, 400 `wrong_password`, 409 `demo`.
- `POST /api/account/password` `{ current: string, next: string }` → `{ok:true}`; signs out every other device. 401 `wrong_password`, 400 `password_short|password_weak|password_long`.
- `DELETE /api/account/sessions` → `{ ok: true, ended: number }` (keeps this session).
- `POST /api/account/tour` → first-time guide done; `DELETE` → show it again. Both `{ok:true}`.
- `GET /api/whatsapp/link` → `{ ready: boolean, linked: { phone: string, linkedAt: string } | null }`; `POST` → `{ code, open /*wa.me link or ""*/, sms /*sms: link or ""*/, number, minutes: 10 }` (501 `whatsapp_setup`, 409 `demo`); `DELETE` → `{ok:true}`.
- `GET /api/team` (owner) → `Team` (`lib/team.ts`): `{ members: {userId,name,email,role,lastLoginAt}[], invites: {id,email,expiresAt}[], seats: number|null, used: number }`.

## 5. Creating an invoice or estimate

### POST /api/parse — words → draft
```ts
// request
{ transcript: string,                              // required; trimmed length ≥ 3; cut to 5000 chars
  answers?: { question: string; answer: string }[] // SECOND PASS only. Max 3, each side ≤200 chars; pairs with an empty side are dropped.
}                                                  // Its presence (even []) means "already asked": the reply has no questions.
```
There is **no `kind` or `lang` in the request**: language comes from `settings.lang`; the kind chosen on screen is applied client-side (it overrides `ParsedRequest.kind`). The server also loads the account's price catalog (`catalog(accountId)`: latest price for each past item) itself.
```ts
// 200 response = ParsedRequest (lib/ai/parse.ts)
export interface ParsedRequest {
  kind: DocKind;
  customerName: string;        // "" when not said
  items: DraftItem[];
  notes: string;
  jobAddress: string;          // where the work is done, ONLY if he said or typed it; "" otherwise (Dec 30)
  questions: FollowUp[];       // 0–3 on the first pass, always [] on the second
  model: string;
  promptVersion: string;
}
export interface DraftItem extends LineItem { needsConfirm: boolean }   // needsConfirm === (source === "suggested")
export interface FollowUp { question: string; options: string[] }       // question ≤120 chars; ≤4 options, each ≤40
```
Server guarantees: a `"said"` price not found among the amounts in the words, a `"catalog"` price not in the catalog, or a quantity not heard becomes `source: "suggested"` with a `basis` text (e.g. "No escuché este precio con claridad; confírmalo." / "Revisa la cantidad." / "Precio estimado."). `source` is never `"typed"` from this route.
`jobAddress` is never guessed or completed: the server keeps the model's address only when every number in it, every word of four letters or more and any state's two letters are in the words he said (`saidAddress` in `lib/ai/parse.ts`); otherwise it is `""` and the owner types it. Put it in the review screen's "Dirección del trabajo" field and send it back as `jobAddress` when saving.
Errors: 400 `empty`; 402 Block; 422 `not_understood`; 501 `ai_setup` / `ai_key`; 502 `ai_failed`. Up to 60 s. Each call counts one AI request.

### POST /api/transcribe — recording → text (**multipart**)
Field **`audio`** (one file part; its part `Content-Type` decides the format). Accepted types: `audio/ogg, audio/opus, audio/webm, video/webm, audio/mp4, audio/m4a, audio/x-m4a, audio/aac, audio/mpeg, audio/mp3, audio/wav, audio/x-wav, audio/amr`; missing type is treated as `audio/webm`. ≤ 20 MB, ≥ 200 bytes. The web app sends a 16 kHz mono 16-bit WAV named `voz.wav`. No language is forced (Spanish/English mixed is fine).
200 `{ "text": string }`. Errors: 400 `no_audio`; 413 `audio_too_big`; 415 `not_audio`; 422 `nothing_heard`; 402 Block; 501 `transcribe_setup` (needs the OpenAI key); 502 `transcribe_failed`.

### POST /api/read-photo (**multipart**)
Field **`photos`**, repeated 1–4 times (JPEG/PNG/WebP/GIF by magic bytes, ≤ 5 MB each; the web app first shrinks to ≤1600 px JPEG q0.85). 200 `{ text: string /*≤3000 chars*/, kindHint: "invoice" | "estimate" | null }`. Errors 400 `no_photo`, `too_many_photos`, `photo_too_big`, `photo_type`; 422 `unreadable`; 402; 501 `ai_setup`/`ai_key`; 502 `read_failed`. The text is appended to the transcript for the user to check, then goes through `/api/parse`.

### POST /api/read-plans (**multipart**)
Field **`plans`** (one PDF, ≤ 20 MB, must start with `%PDF-`). Up to 120 s. 200 `{ summary: string, lines: TakeoffLine[], text: string }`, `TakeoffLine = { item: string; quantity: number; unit: "SF"|"LF"|"EA"|"SY"|"CY"; where: string }`, `text` = one line each: `"<item> — <qty> <unit> (<where>)"`. Errors 400 `no_file`, `file_too_big`, `not_pdf`; 422 `unreadable`; 402; 501; 502 `failed`/`read_failed`. Quantities only, no prices; the client forces kind = estimate.

### /api/wip — the draft in progress (one per user, kept 30 days)
- `GET` → `{ wip: { label: string, data: object, updatedAt: string } | null }`
- `PUT` `{ label: string /*≤120*/, data: object /*JSON ≤ 60,000 chars*/ }` → `{ok:true}`; 400 `bad_wip`.
- `DELETE` → `{ok:true}`. A successful `POST /api/documents` also clears it.
`data` is opaque to the server. The web client's snapshot (reuse it to resume across web and app):
```ts
{ v: 1, stage: "speak" | "review", transcript: string, kind: DocKind, chosenKind: DocKind | null,
  customer: Customer, state: string, taxEnabled: boolean, taxRate: string, dueDays: number, reminderDays: number,
  lateFee: LateFee, payment: PaymentMethods, docLang: Lang, notes: string, jobAddress?: string,
  aiMeta: { model: string; promptVersion: string } | null,
  items: { description: string; quantity: string; price: string /*dollars text, e.g. "2200" or "49.50"*/; source: PriceSource; basis?: string; confirmed: boolean }[] }
```
`label` = `"Factura para Juan · $2,200.00"` (`<invoice|estimate word>[ para|for <name>][ · <total>]`). Saved 700 ms after each change once something exists (review: any item or a customer name; speak: transcript > 3 chars).

### /api/customers
- `GET /api/customers?q=<text>` → **bare array** `(Customer & { id: string; address: string })[]` (`address` = the client's own saved address, `""` if none; the review screen offers it as the job address), at most 5, matching name or company (case-insensitive substring), newest first. `q` shorter than 2 chars → `[]`. This is a search, **not a list** of all clients.
- `GET /api/customers/<id>` → `{ client: Client }`; 404 `not_found`.
- `PATCH /api/customers/<id>` body `{ name /*required*/, company, email, phone, address?: string /*≤300*/, notes?: string /*≤2000*/, whatsappOk?: boolean }` → `{ client: Client }`; 400 `{error:"invalid", errors}`; 404. Also updates the customer on that client's projects and **draft** documents.
- No POST/DELETE: customers are created (or matched by lower-cased name and updated) when a document is saved.
```ts
export interface Client { id: string; name: string; company: string; email: string; phone: string; address: string; notes: string; createdAt: string; whatsappOk?: boolean }
```

### POST /api/documents — save
Body exactly as `Creator.create()` builds it:
```ts
{ kind: "invoice" | "estimate",          // anything but "estimate" → invoice
  lang: "es" | "en",                     // the DOCUMENT's language (what the client reads); anything but "en" → "es"
  customer: { name: string, company: string, email: string, phone: string },
  business: { name, ownerName, address, phone, email, website },   // snapshot printed on the document
  items: { description: string, quantity: number, unitPriceCents: number, source: PriceSource, basis?: string, confirmed: boolean }[],
  state: string,                         // "" or a US state code
  taxEnabled: boolean, taxRate: number,  // rate used only when taxEnabled === true
  dueDays: number, reminderDays: number, // client sends reminderDays 0 for estimates
  lateFee: LateFee, paymentMethods: PaymentMethods,
  notes: string, transcript: string,
  jobAddress?: string,                   // where the work is done (Dec 30). Missing on POST = "". On PUT: missing = keep, "" = clear.
  ai?: { model: string, promptVersion: string } }   // from ParsedRequest; omit for hand-typed documents
```
200 `{ "id": "<uuid>" }` — the document is saved as **`draft`**, numbered, with its public token. Also: counts one document for the month, **overwrites the account's defaults** with this body (`saveDefaults`: business, state, tax, dueDays, paymentMethods, and for invoices reminderDays + lateFee; sets `onboarded = true`), and clears the WIP. Errors: 402 Block; 400 `{ error:"invalid", errors }`; 500 `save_failed`.

**`validateDraft` rules** (`lib/validate.ts`); nothing is saved unless all pass:
- `customer.name` required (≤120); `customer.email` valid if present (lower-cased); `customer.phone` US or empty; `company` ≤120.
- `business.name` required; email/phone as above; `ownerName` ≤120, `address` ≤300, `website` ≤200.
- `items`: 1–50. Each: `description` required (≤200); `0 < quantity ≤ 100000`; `unitPriceCents` integer `0..100_000_000`; `source` not in `said|catalog|suggested|typed` → `"typed"`; **`source: "suggested"` requires `confirmed: true`** (else `items.N: Confirm the suggested price for "…"`); `basis` kept only for suggested (≤200). Numbers may arrive as numeric strings.
- `state`: empty or a valid code. `taxEnabled` must be exactly `true` to tax; then `0 < taxRate ≤ 30` (rounded to 3 decimals); otherwise rate 0.
- `dueDays`: `0..120` (truncated). `reminderDays` ∈ `{0,3,7,14,30}` (checked even for estimates; stored as 0 for estimates).
- `lateFee` (invoices only; estimates always `{type:"none"}`): `flat` → integer `0 < amountCents ≤ 1_000_000`, `graceDays 0..90`; `percent` → `0 < percent ≤ 10`, `graceDays 0..90`; anything else → none.
- `paymentMethods`: only entries with `enabled === true` are kept; each needs its detail (`check.payableTo` ≤120, `zelle.handle`, `venmo.handle`, `bank.details` ≤400, `card.link` matching `^https://\S+$` ≤300, `other.text` ≤300; `cash` none); at least one.
- `notes` ≤1000, `transcript` ≤5000 (cut, not rejected).
- `jobAddress` (optional string): made one line (control characters and line breaks become spaces, runs of spaces collapse, trimmed) and cut at 300 characters, never rejected. Anything that isn't a string counts as the key being missing.
Totals are computed by the server: line = `round(quantity × unitPriceCents)`, tax = `round(subtotal × taxRate / 100)`, `dueDate = today + dueDays` (UTC).

### /api/documents/<id>
- **`PUT`** (no GET or DELETE). Same body as POST, with one difference: **`jobAddress` left out keeps the address the document has** (app builds from before Dec 30 send the whole document without the key, and must not wipe an address typed on the website); `jobAddress: ""` clears it. Rewrites a **draft or a sent document** in place (same number and link). A draft's issue date becomes today; a sent one keeps its issue date, and `dueDays` counts from it. 200 `{ id, wasSent }`. Errors 404 `not_found`; 409 `closed` (paid, void, accepted); 400 `kind_changed`; 400 `{error:"invalid",errors}`; 500 `save_failed`. (Until Dec 26 a sent document answered 409 `not_draft`.)

### PATCH /api/documents/<id>/customer
Body `{ phone?: "10 digits or +1…", email?: "…" }`: the client's contact on this document and on the saved client. A field left out isn't touched; `""` clears it. 200 `{ customer: { name, company, email, phone } }`. Errors 400 `invalid` (neither field), 400 `phone_invalid`, 400 `invalid_email`, 404 `not_found`, 409 `closed` (void).

### POST / DELETE /api/documents/<id>/schedule
`POST { at: "<ISO instant>", channel: "email"|"sms"|"whatsapp" }` for a draft or sent document, 5 minutes to 60 days ahead. 200 `{ scheduledSendAt, scheduledChannel }`. Errors 400 `bad_time`, 400 `bad_channel`, 404 `not_found`, 409 `closed`, 409 `demo`, 501 `setup`, 409 `no_recipient`, 409 `no_consent`. One schedule per document (a new one replaces it). `DELETE` → `{ ok: true }`. Sent by `/api/cron/scheduled` every 15 minutes.

### PATCH /api/documents/<id>/follow-ups
`{ on: boolean }` → `{ followUps: boolean }` (whether Loro follows this document up after the change). 400 `invalid`, 404 `not_found`.

`GET /api/app/documents/<id>` adds `doc.scheduledSendAt`, `doc.scheduledChannel` (both nullable) and, beside `doc`, `followUps: { on, sent, next: { on: "YYYY-MM-DD", kind } | null }` with `kind` one of `unopened`, `due_soon`, `due`, `overdue`, `expiring`. Each row of `GET /api/app/documents` adds `scheduledSendAt` and `scheduledChannel`.

`GET /api/app/documents/<id>` also has `doc.jobAddress: string` (Dec 30): where the work is done, one line, `""` when the document has none. Show it with the client's details; when it is empty on a draft or sent document, offer "Agregar la dirección del trabajo" / "Add the job address", which opens the edit screen. `POST /api/documents/<id>/convert` copies it to the invoice. The PDF and the client's page print it under "Para" as "DIRECCIÓN DEL TRABAJO" / "JOB ADDRESS"; the email has a row "Trabajo en" / "Job at".

Projects: `Project.address: string` (`""` when none). `POST /api/projects` takes `address?: string` (same cleaning; left empty on a project made from an estimate, it takes the estimate's `jobAddress`). `PATCH /api/projects/<id> { address: string }` → `{ address }` (400 `invalid` when it isn't a string, 404 `not_found`); `""` clears it. The invoices a project makes for its milestones carry the project's address as their `jobAddress`.

### POST /api/documents/<id>/status
Body `{ status: DocStatus, via?: "whatsapp" }` → `{ok:true}`. 404 `not_found`; 409 `not_allowed`. Allowed moves (`ALLOWED` in `lib/doc-list.ts`):

| from | invoice → | estimate → |
|---|---|---|
| draft | sent, paid, void | sent, accepted, void |
| sent | paid, void | accepted, void |
| paid | sent (= "mark unpaid") | — |
| accepted | — | sent, void |
| void | — | — |

`paid` here records `paidVia: "manual"`. `via: "whatsapp"` with `draft → sent` also stamps `sentAt` and logs `shared_whatsapp` (the owner sent it from his own WhatsApp). The web "Copy link" button first posts `{status:"sent"}` for a draft, because the public page 404s for drafts.

### POST /api/documents/<id>/send
Body `{ channel: "email" | "sms" | "whatsapp" }` → `{ok:true}`; the document becomes `sent` (first send) and the event is logged. Up to 60 s.
Errors: 400 `bad_channel`; 404 `not_found`; 501 `setup` (provider not configured; for WhatsApp also when no approved template); 502 `failed` (provider refused; detail is in the document's history); 409 `no_recipient` (no email / phone on the customer), `no_consent` (WhatsApp: client hasn't agreed, `Client.whatsappOk`), `closed` (paid or void), `demo`.
Email carries the PDF and a button to the public page; SMS/WhatsApp carry the link.

### GET /api/documents/<id>/pdf
`application/pdf`, `Content-Disposition: inline; filename="<number>.pdf"`, `Cache-Control: no-store`. 404 `not_found`. Needs the cookie (load with the session, not in an external browser).

### POST /api/documents/<id>/convert
No body. Estimate → new **draft invoice** (same customer/items; today's saved due days, reminders, late fee; `suggested` prices become `typed`). The estimate becomes `accepted` if it wasn't. 200 `{ id: "<new invoice id>" }`. 404; 409 `not_allowed` (not an estimate, or void); 402 Block; 500 `save_failed`.

### POST /api/documents/bulk
Body `{ ids: string[] /*1–100, unique*/, action: "paid" | "void" | "remind" }`.
200 `{ action, done: number, skipped: { id: string; reason: "not_invoice" | "already" | "closed" | "not_sent" | "not_found" }[], failed: { id: string; reason: "setup" | "no_recipient" | "failed" | "closed" | "demo" | "no_consent" }[] }`. 400 `invalid`. `remind` applies to sent invoices only and goes by email if the customer has one, else SMS. Up to 300 s.

### GET /api/documents/export
Query = the list filters: `q`, `status` (`all|draft|sent|overdue|paid|void|accepted`), `kind` (`invoice|estimate`), `from`, `to` (`YYYY-MM-DD`, by issue date). Returns **CSV** (`text/csv; charset=utf-8`, attachment, UTF-8 BOM, up to 5000 rows), headers in the account's language: Number, Type, Status, Customer, Company, Email, Phone, Date, Due, Items, Subtotal, Tax, Total, Late fee today, Balance today, Paid on (money as plain decimals). 500 `export_failed`. This is the **only** machine-readable list of documents today.

### What `components/Creator.tsx` does, step by step
Props from Home: `lang`, `defaults: Settings`, `ai`, `cloudVoice`, `cloudEars`, `edit?: Doc` (draft being edited), `resume?: Wip`. Stages: `speak` → (`details`) → `review` → `wizard`.

1. **Speak screen.** Title `speakPrompt` "¿Qué hacemos hoy?" / "What are we doing today?"; subtitle "Dime el trabajo y te hago la factura o el estimado." / "Tell me the job and I'll write the invoice or estimate."; three tappable examples (es: «Factura para Juan, pinté la cocina, $2,200» · «Estimado para Ana: baño completo, $8,500» · «Factura a Carlos, 3 cuartos, $3,100 y materiales $400»). Text box placeholder "Dile a Loro el trabajo…" / "Tell Loro about the job…" ("El trabajo para la factura…/estimado…" when a kind is chosen); footer "Escribe o toca el botón para hablar con Loro" / "Type, or tap the button to talk with Loro". "+" menu: kind switch `makeAuto` Loro decide / `makeInvoice` Factura / `makeEstimate` Estimado (hint "Una factura va a Facturas; un estimado, a Proyectos"), Foto (→ `/api/read-photo`), Planos PDF (→ `/api/read-plans`), "Escribir a mano / Type it myself" (straight to review with one empty typed item). If a WIP exists: "Te quedaste aquí / You left off here" + label, buttons Seguir/Continue (restore) and Descartar/Discard (`DELETE /api/wip`). If `ai` is false: "Loro no está conectado todavía. Mientras tanto, puedes escribir los conceptos tú."
2. **Getting the words.** Typed: send button (enabled at ≥3 chars) → `understand()`. Voice: mic opens full-screen `VoiceMode` and starts listening. Web listening order (`useSpeech.start`): server transcription (record → `/api/transcribe`) when configured; else Azure streaming with `POST /api/speech-token`; else the device's recognizer. A native client may use its own recognizer and only needs the final text. End of turn (Dec 30: Loro waits longer, people stop to think mid-job): on the website's recorder, 2.2 s of quiet after speech (`END_QUIET_MS`; 9 s of nothing); in the apps, with live words, **3.6 s** after the last word while the thought looks unfinished (fewer than 4 words so far, or the last word, lower-cased with punctuation stripped, is one of `y e o u ni de del la el los las un una unos unas para por con en a al que más mas también tambien pero como son es cuesta cuestan vale cobré cobre total precio` in Spanish / `and or the a an for to of with in at plus also but is was costs cost price total by` in English) and **2.4 s** otherwise (9 s if nothing said; "Listo" ends it at once; iPhone: `VoicePause.after` in `native/Sources/LoroVoice/VoicePause.swift`, which uses the list of the language being listened for); then 350 ms more before judging. Tapping the orb while Loro talks cuts him off and listens.
3. **Too little.** Fewer than 3 words → no request. Loro says (voice mode): some words: "Necesito un poco más. Dime el cliente, el trabajo y el precio." / "I need a bit more. Tell me the client, the job and the price."; none: "No te escuché. Toca el círculo y dime el cliente, el trabajo y el precio." / "I didn't hear you. Tap the circle and tell me the client, the job and the price." On screen: "Solo escuché «…». Dime el cliente, el trabajo y el precio: «Factura para Juan, pinté la cocina, $2,200»." / "No escuché nada. Toca el círculo y dime el trabajo."
4. **First pass**: `POST /api/parse { transcript }`. While waiting the screen shows, 1.5 s apart: "Leyendo el trabajo…", "Revisando tus precios…", "Armando la factura…", "Casi listo…" (en: "Reading the job…", "Checking your prices…", "Putting it together…", "Almost there…"). Failure: on-screen `blockMessage(code)` or, for `not_understood`, "No entendí los conceptos. Dilo otra vez con cada cosa y su precio, o escríbelos tú." / "I couldn't make out the items. Say it again with each thing and its price, or type them yourself.", else `errorGeneric`; in voice mode Loro says "No te entendí. Dímelo otra vez con cada cosa y su precio." / "I didn't get that. Say it again with each thing and its price."
5. **Not a job** (voice only): no `customerName`, every item price 0 and fewer than 8 words → nothing opens; Loro says "No escuché un trabajo. Dime el cliente, el trabajo y el precio." / "I didn't hear a job. Tell me the client, the job and the price."; transcript is cleared.
6. **Questions** (`questions.length > 0`):
   - *Voice conversation*: for each question Loro speaks it (first one prefixed "Bien. " / "Got it. "), then listens; the spoken answer is the answer, silence skips it. After the last one: if any answer was given → second pass `POST /api/parse { transcript, answers: [{question, answer}] }` (answered ones only), else the first pass is used as is.
   - *Typed* (stage `details`, a dialog): header `detailsTitle` "Unas preguntas rápidas / A few quick questions" · "n de N"; Loro says `"<detailsTitle>. <first question>"`, then each next question alone. Per question: option chips, free text (`otherAnswer` "Otra respuesta…"), mic, `next`, `skip` Saltar; `skipAll` "Hacer la factura sin más detalles / Make the invoice without more details"; hint `detailsHint`; while the second pass runs: `writingInvoice` "Escribiendo la factura con tus respuestas…". Same second-pass rule.
7. **Show the draft** (`showParsed`): kind = the chosen kind, else `p.kind`; customer name, items (each `confirmed = source !== "suggested"`), notes, `aiMeta = {model, promptVersion}`; `GET /api/customers?q=<name>` for suggestions. Loro speaks the summary built **client-side** by `spokenSummary` (`lib/voice.ts`), from the items on screen, tax 0:
   - es: `Listo. Una factura|Un estimado[ para <cliente>]: <desc>, [<qty> × ]<$precio>[, precio sugerido]; …[; y N más]. Total: <$total>.[ Revisa los precios sugeridos antes de seguir.]`
   - en: `Done. An invoice|estimate[ for <customer>]: <desc>, [<qty> × ]<$price>[, suggested price]; …[; and N more]. Total: <$total>.[ Check the suggested prices before you continue.]`
   - At most 4 items read; money via `Intl.NumberFormat(es-US|en-US, USD)` with no decimals for whole dollars.
   - Spoken only if `settings.voiceOn`, or always when the draft came from the voice conversation.
8. **Review** (`reviewItems` "Revisa los conceptos / Check the items"): invoice/estimate chips; the summary bubble; "`heard` Lo que escuché: “…”"; `listenAgain`; customer name; per item: badges `suggested` "Precio sugerido" / `fromBefore` "Precio que cobraste antes", description, `quantity` Cant., `price` Precio ($), `remove`; a suggested item shows its `basis` and the checkbox `confirmPrice` "Confirmo este precio". **Typing a price sets `source: "typed"`, `confirmed: true` and drops `basis`.** `addItem` adds a typed line (qty 1). Subtotal. `confirmAll` warning while any suggestion is unconfirmed. Next is enabled when every item has a description, qty > 0, a parseable price (`parseMoney`: `$`, commas, ≤2 decimals) and no unconfirmed suggestion, and the customer has a name.
9. **Wizard**, one card per step, each question spoken on entry (if voice is on). Steps: invoice `customer, business, tax, due, late, pay`; estimate `customer, business, tax, due, pay`. Header "`step` n `of` N · Factura|Estimado".
   - customer — `qCustomer` "¿A quién se la mandamos?" / "Who are we sending it to?": name (suggestion chips fill all four fields), `customerCompany`, `customerEmail`, `customerPhone`; hint `contactHint`. Needs a name.
   - business — `qBusiness` "¿Cómo se llama tu empresa?": `businessName`, `yourName`, `yourPhone`, `yourEmail`, `yourAddress`; hint `rememberHint`. Needs a name. Prefilled from settings.
   - tax — `qState` "¿En qué estado trabajas?" + `qTax` "¿Vas a cobrar impuestos?" (spoken together): state, Sí/No, `taxRate` + `taxHint`. If on: 0 < rate ≤ 30.
   - due — invoice: `qDue` "¿Cuándo te tienen que pagar?" chips 0 `onReceipt` Al recibirla, 7/15/30 `inDays(n)` "En n días"; plus `qReminders` "¿Cada cuánto mandamos recordatorios si no pagan?" chips 0 `never` Nunca, `everyDays(n)`; hint `remindersHint`. Estimate: "¿Por cuántos días vale el estimado?" / "How many days is the estimate valid?" chips 7/15/30 only.
   - late (invoice) — `qLate` "¿Cobras recargo por pago tardío?": `lateNone` No / `lateFlat` Cantidad fija (starts $25, 5 grace days) / `latePercent` Porcentaje al mes (starts 1.5%, 5 grace days); `lateAmount`, `latePercentLabel`, `graceDays`; warning `lateHint`.
   - pay — `qPay` "¿Cómo quieres que te paguen?": zelle, venmo, check, bank, cash, card, other (labels `payZelle…payOther`, detail placeholders `zelleHandle`, `venmoHandle`, `payableTo`, `bankDetails`, `cardLink`, `otherText`); `docLang` Idioma del documento (Español/English); `notes`; `total`. Needs ≥1 enabled method. Button `generate` Crear / Create (`generating` Creando…).
10. **Save**: `POST /api/documents` (or `PUT /api/documents/<id>` when editing a draft) with the body in the previous section, `items` = `{ description (trimmed), quantity: Number(text), unitPriceCents: parseMoney(text), source, basis, confirmed }`. On 200 the browser goes to `/documents/<id>` (the detail page, where sending happens). On error: `blockMessage(error)` or each `errorText(e, lang)`, else `errorGeneric`.

How speech is produced (`components/useVoice.ts`): with a cloud voice, the text is split into sentence pieces (`speakPieces`: split on `.!?…`, a piece under 25 chars joins the next), **one `POST /api/speak { text }` per piece, all requested at once, played in order**; clips are cached per text. If a request or playback fails, the rest is spoken by the device's own voice. Without a cloud voice (501) the device voice is used. A spoken turn is considered over after `4000 + 110 × chars` ms at the latest.

`VoiceMode` status lines: "Te escucho / Listening", "Loro está pensando… / Loro is thinking…", "Loro está hablando · toca para interrumpir / Loro is talking · tap to cut in", "Escribiendo lo que dijiste… / Writing down what you said…", "Toca el círculo para hablar / Tap the circle to talk", "Toca el círculo para seguir hablando / Tap the circle to keep talking", "Sin permiso para el micrófono / No microphone permission"; prompt "Dime el trabajo como se lo dirías a tu cliente / Say the job the way you'd tell your client"; buttons Escribir/Type, Listo/Done, Cerrar/Close; link "Cambiar la voz de Loro / Change Loro's voice".

### POST /api/prices/guide — Loro's price guide (Dec 30)
Signed in, any member; counts as one AI request. Body `{ "items": [{ "description": string /*3–200 chars*/, "unit": "job"|"hour"|"day"|"sqft"|"lf"|"room"|"each" /*anything else = "job"*/, "quantity"?: number /*a document line's quantity; the answer is still for ONE unit*/ }] }`, 1 to 12 items.
200 (`Cache-Control: no-store`): `{ "guides": ({ lowCents: number, highCents: number, note: string } | null)[], "yours": ({ cents: number, unit: PriceUnit, from: "list" | "past" } | null)[], "state": string }`. `guides[i]` / `yours[i]` belong to `items[i]`; `null` guide = Loro has no guide for that job with that unit; `yours` is his own number for the same job word for word (`"list"` = his price list, `"past"` = what he charged before, always unit `job`).
Errors: 400 `invalid`; 401 `signed_out`; 402 Block; 501 `ai_setup` / `ai_key`; 502 `guide_failed`. A server from before Dec 30 answers 404: the apps say "Todavía no está disponible. Actualiza Loro en unos días."
What the screens do with it (the website and the iPhone app; Android is built against the same rules): **Mis precios** has one button per group, "Guía de precios de Loro"; one tap asks for the group's lines that have a job name (3+ characters) and no guide yet, the ones without a price first, 12 at most; under each line the range ("Lo típico: $2.50–$4.50 por pie² en MD." + note), three amounts to tap (low, the round middle `guideMid`, high) that fill the price box and save nothing until Guardar, a warning when his price is under 60% of the low end or over 160% of the high end, and one caution at the foot once a guide shows. A guide belongs to the job name and unit it was asked for. **Review of a document**: under each line with a description of 3+ characters, the link "¿Cuánto cobrar?" asks for that one line (`unit: "job"`, `quantity` when it isn't 1); a tapped amount is the line's price as typed by him (`source: "typed"`, confirmed); changing the description or the quantity brings the link back. Numbers and wording: `lib/price-guide.ts`; on iPhone `GuideLogic` in `native/Sources/LoroKit/Models/PriceGuide.swift` (the iPhone draws Loro's sparkle as an icon where the website writes "✦", and also offers the guide in the first-time prices step and for the common jobs of Mis precios).

## 6. Chat with Loro — /api/loro

### GET /api/loro?path=<page path>
200 `{ kind: PageKind, canPlan: boolean, suggestions: string[], ready: boolean }` (`ready` = AI key configured).
`PageKind = "planner" | "project" | "document" | "client" | "projects" | "documents" | "clients" | "settings" | "home"`, derived from the path: `/projects/new` planner, `/projects/<uuid>` project, `/documents/<uuid>` document, `/clients/<uuid>` client, `/projects`, `/documents`, `/clients`, `/settings` or `/account` → settings, anything else → home.

### POST /api/loro
```ts
{ path?: string,                                  // the "page" being asked about; default "/"; ≤300 chars. This is the only context parameter.
  messages: { role: "user" | "assistant"; text: string }[],   // required; last 20 used; strictly alternating; last must be "user"; each text non-empty, cut to 2000
  draft?: { name: string; description: string; totalCents: number | null; estimateId: string | null } | null }  // only meaningful with path "/projects/new"
```
200 `{ reply: string /*plain text, no markdown*/, plan: PlanMilestone[] | null, kind: PageKind }`
`PlanMilestone = { name: string; sharePercent: number; steps: string[]; days?: number }` (only on the planner page).
Errors: 400 `bad_messages`; 402 Block; 501 `ai_setup` / `ai_key`; 502 `loro_failed`. One AI request per message. **Nothing is saved server-side**: the client keeps the conversation and resends it. The page's facts are read from the database by path (home/documents/clients/settings: money owed, overdue, paid this month, drafts, last 15 documents; a document path: that document's lines and status).

### `components/LoroChat.tsx`
Conversation kept in `sessionStorage` under `loro:<path>` (last 40 turns), per page; sends the last 20. Text only (no speech). Opening line: "Pregúntame lo que quieras de lo que ves aquí: cuánto falta por cobrar, qué sigue, dónde está algo en la app." / "Ask me anything about what you see here: what's left to collect, what's next, where something is in the app." Suggestion chips from GET (home: "¿Cuánto me deben?", "¿Qué facturas están vencidas?", "¿Cómo hago una factura por voz?"). Placeholder "Pregúntale a Loro… / Ask Loro…", max 2000 chars; thinking "Loro está pensando… / Loro is thinking…"; "Borrar / Clear". Errors: 402 → `blockMessage`; `ai_setup`/`ai_key` → `aiSetupMessage`; `bad_messages` → "Escribe tu pregunta primero."; else "Loro no pudo responder. Intenta de nuevo." / "Loro couldn't answer. Try again." On failure the question goes back into the box.

## 7. Voice

### POST /api/speak
Body `{ text: string /*required, trimmed, ≤1500 chars*/, voice?: string /*a sample: a VoiceChoice name for the account's language; anything else is ignored*/ }`.
200 **`audio/mpeg`** (MP3 bytes), `Cache-Control: private, no-store`. The voice always comes from the saved settings (`voiceName`, `voiceGender`, `country`, `lang`). Errors: 400 `empty`, `too_long`; 501 `voice_setup` (use the device voice); 502 `voice_failed`. Counts `voice_chars`; **not** blocked by plan limits.

### POST /api/speech-token
No body. 200 `{ token: string, region: string }` — a short-lived Azure Speech authorization token for the Azure Speech SDK (`SpeechConfig.fromAuthorizationToken(token, region)`; the web app listens in `es-US` or `en-US` with a 900 ms segmentation silence). Errors: 501 `listen_setup` (no Azure); 402 Block; 502 `listen_failed`. Optional for a native client with its own recognizer.

## 8. Push — /api/push/register

- `POST` `{ token: string }` — the APNs device token as **hex**, 32–200 chars, lower-cased by the server (`/^[0-9a-f]{32,200}$/`). 200 `{ok:true}`; 400 `bad_token`. A phone belongs to whoever registered it last (upsert on token → user + account).
- `DELETE` `{ token }` → `{ok:true}` (call before logout).
- Server sends to Apple's **production** APNs with topic `APNS_TOPIC`, default **`com.loroai.app`**: a native app with another bundle id needs that env changed. Payload: `{ "aps": { "alert": { "title", "body" }, "sound": "default" }, "url": "/documents/<id>" }` (`url` is an app path; admin help notices use `/admin/help`). Sent for: sent, reminder, viewed, email opened, bounced, accepted by customer, paid online, payment failed, client replied on WhatsApp.

## 9. Screens with no JSON API (server-rendered)

**JSON reads that exist today:** `GET /api/wip`, `GET /api/customers?q=` (search, max 5), `GET /api/customers/<id>`, `GET /api/loro?path=`, `GET /api/voices`, `GET /api/whatsapp/link`, `GET /api/team` (owner), `GET /api/workers`, `GET /api/projects/<id>/change-orders`, `/costs`, `/proposal`. Non-JSON: `GET /api/documents/export` (CSV), `/api/documents/<id>/pdf`, `/api/settings/logo`.
**There is no `GET /api/documents`, no `GET /api/documents/<id>`, no `GET /api/settings`, no list of all customers, no dashboard numbers, no "me".** Each new endpoint below wraps the named functions (all take `accountId` first and are account-scoped).

### Home — `app/page.tsx`
`pageCtx()`; `getSettings(acct): Promise<Settings>` (`lib/store.ts`; redirect to `/welcome` if `!onboarded`); `?edit=<id>` → `getDocument(acct, id): Promise<Doc | null>` (edited only when `status === "draft"`); `getWip(userId, accountId): Promise<Wip | null>` (`lib/wip.ts`, = `GET /api/wip`); flags `aiConfigured()`, `speechConfigured()`, `transcribeConfigured()`; `headerUser(ctx)`; first-time tour when `!ctx.tourDone` (`LoroTour`, props `plan`, `whatsapp = ctx.whatsappWanted`; finish → `POST /api/account/tour`). Phone title: "Hola, <first name>" / "Hi, <first name>".

### Documents — `app/documents/page.tsx`
Query: the filters (`parseFilters`: `q`, `status`, `kind`, `from`, `to`, `page`; `PAGE_SIZE = 50`) plus `period` = `"month" | "30" | "90" | "year"` (default month). `today = todayIso()` (UTC). Calls, in parallel:
```ts
getSettings(acct): Promise<Settings>
documentTotals(acct, today): Promise<{ owed: {count, cents}; overdue: {count, cents}; paidThisMonth: {count, cents}; drafts: number }>   // owed/overdue include today's late fees
searchDocuments(acct, f: DocFilters, today, { limit: 50, offset: (page-1)*50 }): Promise<{ docs: Doc[]; total: number }>   // newest first
invoiceMonths(acct, since /*"YYYY-MM-01", 6 months back*/): Promise<{ month: string; billed: number; collected: number; online: number }[]>
estimateTotals(acct, today): Promise<{ open: {count, cents}; acceptedThisMonth: {count, cents}; accepted90: number; declined90: number; converted90: number; drafts: number }>
openInvoices(acct): Promise<Doc[]>                                   // sent invoices
periodSummary(acct, from, to): Promise<PeriodSummary>                // range from periodRange(period, today)
recentActivity(acct, 8): Promise<{ kind: string; at: string; docId: string; number: string; docKind: DocKind; customer: string; detail: string }[]>
```
```ts
type PeriodSummary = {
  invoices: { issued: {count, cents}; collected: {count, cents}; online: {count, cents}; avgDaysToPay: number | null; voided: number };
  estimates: { sent: {count, cents}; accepted: {count, cents}; declined: {count, cents}; open: {count, cents}; converted: number };
  remindersSent: number; drafts: number; estimatesWaiting: number };
export interface DocFilters { q: string; status: "all"|"draft"|"sent"|"overdue"|"paid"|"void"|"accepted"; kind: "all" | DocKind; from: string | null; to: string | null; page: number }
```
Pure helpers over those (`lib/dashboard.ts`): `aging(open, today): { current, d1_30, d31_60, d61 }` (each `{count, cents}`), `topOwing(open, today, 4): { name, cents, count }[]`, `acceptanceRate(accepted, declined): number | null`, `monthKeys(today, 6)`, `byMonth(keys, rows, empty)`, `periodRange(period, today): { from, to }`; `isOverdue(doc, today)` = sent invoice with `dueDate < today`.
**The numbers at the top** (phones): invoices tab → "Por cobrar / To collect" = `totals.owed.cents`, and "Cobrado / Collected · <period>" = `sum.invoices.collected.cents`; estimates tab → "Esperando respuesta / Awaiting an answer" = `est.open.cents`, "Aceptados / Accepted · <period>" = `sum.estimates.accepted.cents`. Desktop KPIs add Vencido/Overdue (`totals.overdue`), Facturado/Invoiced (`sum.invoices.issued`), Estimados abiertos (`est.open`), Tasa de aceptación (`acceptanceRate`), Estimados enviados, Aceptados. Tabs: Todo/All, Facturas/Invoices (`kind=invoice`), Estimados/Estimates (`kind=estimate`). Period labels: Este mes / Últimos 30 días / Últimos 90 días / Este año.
Each list row is built as: `{ id, number, kind, status, customer: company ? "name · company" : name, summary: items' descriptions joined by ", ", issueDate, dueDate, totalCents, overdue, statusText: overdue ? t.overdue : statusLabel(t, status), viewCount }`. Bulk actions → `POST /api/documents/bulk`. Empty: `nothingYet` / `noMatches`.

### Document detail — `app/documents/[id]/page.tsx`
```ts
getDocument(acct, id): Promise<Doc | null>            // 404 page when null
getSettings(acct): Promise<Settings>
listEvents(doc.id): Promise<{ kind: string; detail: string; at: string }[]>   // newest first, 50
projectForEstimate(acct, doc.id): Promise<string | null>                      // lib/projects-store.ts; only for accepted estimates
publicUrl(doc, base): string                          // `${base}/i/${doc.publicToken}`; base = appBase() (APP_URL, else the production host)
waMeLink(doc.customer.phone, shareText(shareParts(doc, base), doc.lang))      // lib/whatsapp/text.ts + flow.ts: "send from my WhatsApp" link; "" without a phone
emailConfigured(), smsConfigured()                    // lib/send.ts
whatsappConfigured() && waTemplate(doc) && clientAgreedToWhatsApp(doc.id)     // lib/deliver.ts: can Loro's number send it
```
Rendered from them: title "Factura|Estimado <number>" + status badge; seen line (when not draft/void): "👀 <cliente> la abrió N veces · última vez …" or "<cliente> todavía no la ha abierto. Te aviso cuando la abra."; the document (`DocView`: totals, `lateFeeCents`/`amountDueCents(doc, today)`, payment lines, logo from `/api/settings/logo` when `hasLogo`); receipt line for online payments; history (`EVENT_LABELS` map kind → es/en in the page file). Buttons (`DocActions`): Enviar por correo / por mensaje (SMS) / por WhatsApp (`/send`), "Enviar desde mi WhatsApp" (wa.me link, then "¿Ya se la mandaste?" → `/status {status:"sent", via:"whatsapp"}`), Copiar enlace, Descargar PDF, "Ver como lo ve tu cliente ↗" (public URL, not for drafts), Editar (drafts → Home `?edit=<id>`), Marcar pagada / no pagada, Convertir en factura, Marcar aceptado, Anular (confirm). A JSON detail endpoint should return `{ doc, events, publicUrl, whatsappShare, emailReady, smsReady, whatsappLoro, projectId, amountDueCents, lateFeeCents }`.

### More — `app/more/page.tsx`
`getSettings(acct)`; two inline counts (customers; distinct item descriptions = prices); `getTeam(acct, ctx.plan): Promise<Team>` (`lib/team.ts`); `linkStatus(ctx.userId): Promise<{ phone: string; linkedAt: string } | null>` (`lib/whatsapp/links.ts`); `PLANS[ctx.plan].name[lang]`; `ctx.role`, `ctx.isAdmin`, `ctx.name`, `ctx.email`, `ctx.accountName`. Rows: Clientes (count), Estimador, Precios (count), Equipo (owner; "N personas · M lugares libres"), Cobros en línea (owner; `settings.stripeReady`), WhatsApp (linked or not), Ajustes del negocio, Mi cuenta, Voz de Loro (`voiceOn`, `voiceGender`, `countryName`), Admin (`isAdmin`), Ver el recorrido (`DELETE /api/account/tour`), Ayuda y soporte (`/support`), Cerrar sesión (`POST /api/logout`).
Account page (`app/account/page.tsx`) adds `monthUsage(acct): Promise<MonthUsage>` (`{ documents, ai, voiceChars, email, sms, inputTokens, outputTokens }`), `PLANS[plan]` limits (`documentsPerMonth`, `aiPerMonth`, null = no limit), `trialDaysLeft(ctx.trialEndsAt)`.

### Clients — `app/clients/page.tsx`
`listClients(acct): Promise<ClientCard[]>` (`lib/projects-store.ts`; by name, max 500):
```ts
export interface ClientCard extends Client { projects: number; documents: number /*non-draft*/; owedCents: number /*sent invoices' totals*/; paidCents: number }
```
Row: initials, "name · company", pretty phone, "N proyectos · M facturas y estimados", then owed ("Debe/Owes") or paid ("Pagado/Paid"). Detail page: `getClient` (= `GET /api/customers/<id>`), `clientProjects(acct, id)`.

## 10. Types and strings

### 10.1 `lib/types.ts` (verbatim, comments trimmed)
```ts
export type Lang = "es" | "en";
export type DocKind = "invoice" | "estimate";
export type DocStatus = "draft" | "sent" | "paid" | "void" | "accepted";
export type PriceSource = "said" | "catalog" | "suggested" | "typed";

export interface LineItem {
  description: string;
  quantity: number;
  unitPriceCents: number;
  source: PriceSource;
  basis?: string;
}

export type LateFee =
  | { type: "none" }
  | { type: "flat"; amountCents: number; graceDays: number }
  | { type: "percent"; percent: number; graceDays: number };

export type LegalEntity = "llc" | "corp" | "sole" | "none";

export interface PaymentMethods {
  check?: { enabled: boolean; payableTo: string };
  zelle?: { enabled: boolean; handle: string };
  venmo?: { enabled: boolean; handle: string };
  bank?: { enabled: boolean; details: string };
  cash?: { enabled: boolean };
  card?: { enabled: boolean; link: string };
  other?: { enabled: boolean; text: string };
}

export interface Business { name: string; ownerName: string; address: string; phone: string; email: string; website: string }
export interface Customer { name: string; company: string; email: string; phone: string }

export interface Settings extends Business {
  hasLogo: boolean;
  lang: Lang;
  state: string;
  taxEnabled: boolean;
  taxRate: number;
  dueDays: number;
  reminderDays: number;
  lateFee: LateFee;
  paymentMethods: PaymentMethods;
  onboarded: boolean;
  country: string;
  voiceOn: boolean;
  voiceGender: "female" | "male";
  voiceName: string;
  trade: string;
  legalEntity?: LegalEntity | null;
  hasEin?: boolean | null;
  stripeAccountId: string;
  stripeReady: boolean;
  stripeDetailsSubmitted: boolean;
  markupPercent: number;
  contingencyPercent: number;
  achFeeBps: number;
  achFeeCapCents: number;
  cardFeeBps: number;
  stripeAchEnabled: boolean;
}

export interface Doc {
  id: string;
  accountId: string;
  kind: DocKind;
  number: string;
  status: DocStatus;
  customer: Customer;
  business: Business;
  lang: Lang;
  items: LineItem[];
  state: string;
  taxRate: number;
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
  issueDate: string;
  dueDate: string;
  reminderDays: number;
  lateFee: LateFee;
  paymentMethods: PaymentMethods;
  notes: string;
  jobAddress: string;          // where the work is done; "" when none (Dec 30)
  publicToken: string;
  sentAt: string | null;
  viewedAt?: string | null;
  lastViewedAt?: string | null;
  viewCount?: number;
  paidAt: string | null;
  lastReminderAt: string | null;
  reminderCount: number;
  createdAt: string;
  acceptedAt: string | null;
  acceptedBy: string;
  paidVia: "online" | "manual" | null;
  paidAmountCents: number | null;
  payMethod: "card" | "ach" | null;
  payMethodFeeCents: number;
}

export const REMINDER_CHOICES = [0, 3, 7, 14, 30] as const;
```
`Settings.name` is the **business** name (`Settings extends Business`); the person's name is `Ctx.name`. `Settings.lang` is the app language; `Doc.lang` is the document's.

### 10.2 Money helpers to port (`lib/money.ts`)
`lineTotalCents = round(quantity × unitPriceCents)`; `totals(items, taxRate)`; `lateFeeCents(doc, today)`: nothing until `dueDate + graceDays` has passed; flat = once; percent = `round(total × percent × periods / 100)`, `periods = min(12, ceil(daysLate / 30))`; `amountDueCents` = 0 if paid/void, else total + late fee. `formatMoney` = `Intl.NumberFormat("es-US"|"en-US", USD)`.

### 10.3 Validation messages (`lib/error-text.ts`)
Server messages are English `"field: text"`. `errorText(error, lang)` strips the field and, for Spanish, maps the text by regex (36 entries, e.g. "The customer needs a name." → "Falta el nombre del cliente."; "Add at least one item." → "Agrega por lo menos un concepto."; `Confirm the suggested price for "X".` → "Confirma el precio sugerido de «X»."; "Choose at least one way to get paid." → "Escoge por lo menos una forma de pago."). Unknown text is shown as is. Port that table for Spanish.

### 10.4 Plan-limit texts (`blockMessage`)
| code | es | en |
|---|---|---|
| suspended | Tu cuenta está pausada. Puedes ver y descargar tus facturas, pero no crear nuevas. | Your account is paused. You can see and download your invoices, but not make new ones. |
| trial_over | Tu prueba gratis terminó. Para seguir creando facturas, tu plan tiene que pasar a Loro Invoicing o Loro CRM (mira Mi cuenta). | Your free trial ended. To keep making invoices, your plan needs to move to Loro Invoicing or Loro CRM (see My account). |
| limit_documents | Llegaste al límite de facturas de tu plan este mes. Mira tu uso en Mi cuenta. | You've reached your plan's invoice limit this month. See your use in My account. |
| limit_ai | Llegaste al límite de pedidos al asistente de tu plan este mes. Puedes escribir la factura a mano. | You've reached your plan's assistant limit this month. You can still type the invoice yourself. |
| demo_ai | En la demo, el asistente tiene un límite diario y ya se usó. … | In the demo, the assistant has a daily limit and it's been used up. … |

`aiSetupMessage`: `ai_setup` → "Loro no está conectado todavía (falta la clave de IA)." / "Loro isn't connected yet (the AI key is missing)."; `ai_key` → "La clave de IA de Loro fue rechazada por el proveedor. …" / "Loro's AI key was rejected by the provider. …".
Monthly limits (`PLANS`): free 5 docs / 30 AI / 1 seat; trial 20 / 60 / 3; invoicing 500 / 1500 / 1; crm 2000 / 5000 / 10; comped unlimited.

### 10.5 How strings are organised
- `lib/i18n.ts`: two flat objects, `es` and `en` (236 keys each, same keys; `Dict = typeof es`), read with `dict(lang)`. Most values are strings; some are functions (`docsCount(n)`, `inDays(n)`, `everyDays(n)`, `pageOf(p, n)`, `lateFeeLine(fee, days)`, `bulkDone(action, n)`…). Also exports `US_STATES: [code, name][]` and `statusLabel(t, status)`.
- Other dictionaries: `lib/auth-text.ts` (`authText(lang)`: signed-out screens and account), `lib/setup-text.ts` (`setupText(lang)`: onboarding), `lib/error-text.ts`, `lib/plans.ts` (limits). Many newer strings are inline in components as `lang === "es" ? "…" : "…"` (quoted in sections 2–6 and 9).
- **Home / Creator keys** (`dict`): `speakPrompt` ¿Qué hacemos hoy? / What are we doing today? · `whatToMake` ¿Qué hacemos? / What are we making? · `makeAuto` Loro decide / Loro decides · `makeInvoice` Factura / Invoice · `makeEstimate` Estimado / Estimate · `orType` O escríbelo aquí / Or type it here · `tapToTalk` Toca para hablar / Tap to talk · `listening` Escuchando… toca para terminar / Listening… tap to finish · `thinking` Pensando… / Thinking… · `continue` Continuar / Continue · `micDenied`, `noVoice` · `fromPhoto` Desde una foto / From a photo · `readingPhoto` Leyendo la foto… / Reading the photo… · `photoRead` Esto es lo que leí en la foto. Revísalo, corrige lo que haga falta y toca Continuar. / Here's what I read in the photo. Check it, fix anything that's off, and tap Continue. · `photoUnreadable`, `photoTooMany` (Máximo 4 fotos a la vez.), `photoBad` · `detailsTitle`, `detailsHint`, `otherAnswer`, `skip`, `skipAll`, `writingInvoice` · `reviewItems`, `heard`, `listenAgain`, `customerName` Nombre del cliente / Customer name, `suggested`, `fromBefore`, `confirmPrice`, `confirmAll` Confirma o cambia los precios sugeridos para continuar. / Confirm or change the suggested prices to continue., `description` Descripción, `quantity` Cant. / Qty, `price` Precio / Price, `remove` Quitar, `addItem` Agregar concepto / Add item, `subtotal`, `total` · wizard: `step` Paso / Step, `of` de / of, `invoice` Factura, `estimate` Estimado, `back` Atrás, `next` Siguiente, `qCustomer`, `qBusiness`, `qState`, `qTax`, `qDue`, `qReminders`, `qLate`, `qPay`, `customerCompany` Empresa del cliente (opcional), `customerEmail` Correo del cliente, `customerPhone` Celular del cliente, `contactHint`, `businessName` Nombre de tu empresa, `yourName`, `yourPhone`, `yourEmail`, `yourAddress`, `rememberHint` Guardamos tus respuestas para la próxima vez., `yes` Sí, `no` No, `taxRate` Tasa de impuesto (%), `taxHint`, `onReceipt` Al recibirla / On receipt, `inDays(n)` En n días / In n days, `never` Nunca / Never, `everyDays(n)` Cada n días / Every n days, `remindersHint` Empiezan el día que vence y paran cuando la marques pagada (máximo 6)., `lateNone`, `lateFlat`, `latePercent`, `lateAmount`, `latePercentLabel`, `graceDays`, `lateHint`, `payZelle`, `payVenmo`, `payCheck` Cheque, `payBank` Depósito, ACH o transferencia (wire), `payCash` Efectivo, `payCard` Tarjeta de crédito (enlace de pago), `payOther` Otro, `zelleHandle`, `venmoHandle`, `payableTo` A nombre de, `bankDetails`, `cardLink`, `otherText`, `docLang` Idioma del documento, `notes` Notas (opcional), `generate` Crear / Create, `generating` Creando… / Creating…, `errorGeneric` Algo salió mal. Inténtalo otra vez. / Something went wrong. Please try again.
- **Documents keys** (`dict`): `allDocsTitle` Todas tus facturas y estimados · `owed` Por cobrar / To collect · `overdueTotal` Vencido / Overdue · `withLateFees` con recargos de hoy · `docsCount(n)` n documento(s) · filters `filterAll` Todas / All, `filterDrafts` Borradores, `filterSent` Enviadas, `filterOverdue` Vencidas, `filterPaid` Pagadas, `filterVoid` Anuladas, `filterAccepted` Aceptados · `searchPlaceholder` Buscar cliente, número o concepto · `dateFrom` Desde, `dateTo` Hasta, `applyFilters` Filtrar, `clearFilters` Quitar filtros · `noMatches` Nada coincide con estos filtros. · `nothingYet` Todavía no hay facturas ni estimados. / No invoices or estimates yet. · status `statusDraft` Borrador / Draft, `statusSent` Enviada / Sent, `statusPaid` Pagada / Paid, `statusVoid` Anulada / Void, `statusAccepted` Aceptado / Accepted, `overdue` Vencida / Overdue · `exportCsv` Descargar CSV · `prevPage`, `nextPage`, `pageOf(p,n)` · bulk `selectAll`, `selected(n)`, `bulkPaid` Marcar pagadas, `bulkRemind` Enviar recordatorio, `bulkVoid` Anular, `bulkVoidConfirm(n)`, `bulkDone`, `bulkSkipped(n)`, `bulkFailed(n)`, `bulkSetup` · detail `history` Historial, `readyToSend` ¿Está lista para enviar?, `sendEmail` Enviar por correo, `sendSms` Enviar por mensaje (SMS), `sending`, `sent` Enviada, `copyLink` Copiar enlace, `copied`, `downloadPdf` Descargar PDF, `edit` Editar, `markPaid` Marcar pagada, `markUnpaid` Marcar no pagada, `toInvoice` Convertir en factura, `markAccepted` Marcar aceptado, `voidDoc` Anular, `noEmail` Este cliente no tiene correo., `noPhone` Este cliente no tiene celular., `emailSetup`, `smsSetup`, `setupNeeded`.

## 11. Public client pages (web, no sign-in; the token is the key)

- `GET /i/<publicToken>` — what a client sees: the invoice or estimate, ways to pay, a "Pagar" card when online payment is on (Stripe), accept box for estimates, PDF download. **404 while the document is a draft.** Query `?pago=<cerrada|no|error|…>` after a payment attempt. The owner looking at his own link is not counted as a view.
- `GET /i/<token>/pdf` (PDF), `GET /i/<token>/logo`, `POST /i/<token>/seen` (204; view beacon), `POST /i/<token>/accept` `{ name }` → `{ok:true}` (400 `name_missing`, 409 `not_acceptable`), `POST /i/<token>/pay` (**form post**, field `method=card|ach`, answers **303 redirect** to Stripe Checkout or back to the page).
- `GET /p/<token>` — a project's client page (progress, photos, change orders), with `/p/<token>/logo`, `/p/<token>/photo/<photoId>`, `POST /p/<token>/change-orders/<coId>`.
- These are web pages meant for the customer's browser: open them with `SFSafariViewController` / share the URL; the app should not re-implement them. Build the URL as `<base>/i/<doc.publicToken>` (the server's `publicUrl` uses `APP_URL`, else the production host).
- Other web-only pages: `/reset?token=`, `/signup?invite=`, `/claim`, `/privacy`, `/support`, Stripe onboarding (`POST /api/payments/connect`, `/api/payments/dashboard`).
- Not covered here (exist, same cookie auth): `/api/projects/*`, `/api/estimator/*`, `/api/prices/search`, `/api/workers*`, `/api/team/*`, `/api/admin/*`, `/api/payments/*`.

## Gaps for a native client

**Data rendered on the server with no JSON endpoint**
1. **Who am I / session state**: user name, email, role, isAdmin, account name, plan, status, trial end, tourDone, whatsappWanted (`Ctx`), and feature flags (`aiConfigured`, `speechConfigured`, `transcribeConfigured`, `emailConfigured`, `smsConfigured`). Needed right after login to decide Home vs. onboarding (`settings.onboarded`).
2. **Settings read**: `getSettings()` has no GET. Creator needs all of it as defaults (business, state, tax, dueDays, reminderDays, lateFee, paymentMethods, lang, country, voiceOn).
3. **Documents list** and the numbers above it (`searchDocuments`, `documentTotals`, `estimateTotals`, `periodSummary`, `openInvoices`, `invoiceMonths`, `recentActivity`): only CSV export exists.
4. **Document detail** (`getDocument`, `listEvents`, public URL, send-readiness flags, WhatsApp share link, linked project). Also needed to edit a draft (`?edit=<id>`) and to show the result after `POST /api/documents`, which returns only `{ id }`.
5. **Clients list** (`listClients`); `/api/customers?q=` is a 5-row search needing ≥2 chars.
6. **More / account**: client and price counts, team seats, WhatsApp link status (this one has `GET /api/whatsapp/link`), plan name, month usage and limits, trial days left.
7. **Sign-up availability and invites**: `signupsOpen()`, `inviteEmail(token)`, `teamInvite(token)` are page-only; reset-token validity (`resetTarget`) too.
8. **Setup defaults**: the wizard's starting values come from `getSettings` + `ctx.name` (same gap as 2).

**Browser-only assumptions**
- Auth is a cookie only (`loro_session`, HttpOnly, 30 days, no refresh, no bearer). `proxy.ts` rejects an API call whose cookie isn't a 43-char token before the route runs. Password change, reset and delete-account end sessions → handle 401 `signed_out` anywhere by returning to login.
- No CSRF/Origin check (good for native), and no CORS headers.
- Success bodies of login/signup/reset are just `{ok:true}`; the web app then **navigates** (`/`, `/welcome`) and lets the server render or redirect (`/` → `/welcome` when not onboarded; unauthenticated pages → 307 `/login`). A native client gets no such signal from the API (gap 1).
- After a write the web app calls `window.location.reload()` / `router.refresh()` to re-read server-rendered data (status, send, bulk, language switch). Native needs the read endpoints above.
- **Multipart uploads** with fixed field names: `logo` (settings logo), `audio` (transcribe), `photos` ×1–4 (read-photo), `plans` (read-plans); project photos and receipts likewise. No JSON/base64 alternative.
- **Binary responses**: `/api/speak` (MP3), `/api/documents/<id>/pdf` and `/api/settings/logo` (need the cookie, so they can't be opened in an external browser), `/api/documents/export` (CSV download).
- The customer pay flow is an HTML form post answered with 303 redirects; estimate acceptance and views happen on the public web page.
- Chat history lives in `sessionStorage` (per path); the push token in `localStorage` (`loro:push-token`). Loro's chat context is a **web path** string (`path`), so the native app must send the equivalent path (`/`, `/documents`, `/documents/<id>`, `/clients/<id>`…).
- Voice: sound is "primed" inside a tap for iOS Safari; listening uses the browser/Capacitor recognizer or the Azure JS SDK. None of that applies natively: use `/api/speak` for Loro's voice (fall back to `AVSpeechSynthesizer` on 501/502), and the phone's recognizer or `/api/transcribe` for input.
- Deep links today: `loroai://open/<path>` opens a **web path** inside the Capacitor app; push payloads carry a web path in `url`. Push topic defaults to `com.loroai.app` (production APNs only).
- Language: signed-out pages take `?lang=en`; after sign-in the language is `settings.lang` (account-wide, changed with `POST /api/settings {lang}`), not the device's.
- `POST /api/documents` silently rewrites the account defaults (business details, tax, payment methods…) from the body: always send the complete, current values, never placeholders.
