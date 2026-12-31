# Loro for Android in Kotlin + Jetpack Compose — audit, plan and status

Started Dec 23, 2026. The goal: a native Android app that matches the native iPhone app (`native/`, SwiftUI) screen for screen and talks to the same server. Today's Android app is the website inside a Capacitor shell (`mobile/android`); it stays as it is until this one replaces it.

## 1. What the iPhone app has (the thing to mirror)

Source: `native/Sources/*`, `docs/native-plan.md`, `docs/native-api-contract.md`, the picture galleries (`Shots*`), and the new sign-in contract.

| Area | Screens and states |
|---|---|
| Launch | Loro breathing while the app asks the server who is here; "No hay conexión" with retry. |
| Signed out | The **door**: moving collage (Loro tiles + product tiles drawn in code), "Tú hablas, / Loro factura.", Continue with Apple (iPhone only), Continue with phone, Continue with email, ES/EN, the privacy line. **Phone**: number with a fixed +1, formatting as typed. **Code**: six boxes, autofill from the text message, checks itself, wrong code shakes, resend with countdown, change number. Results: signed in / new account → questions / "link": sign in once with email to connect the phone. **Email sign-in**, **forgot password**. |
| Sign-up questions | Language, name, birthday (can skip), business name, cell, email + password, plan (Free / Invoicing $49 / CRM $250), WhatsApp yes/no. A phone sign-up skips the cell and the email/password steps. |
| Business setup | Hello, business name + owner + **several trades**, registered? (LLC/corp/sole/not yet, EIN, website), contact, state + sales tax, how you get paid + due days + reminders, voice (country accent, woman/man, app language), **prices step** (his own price list, starters per trade), logo, help offers (website $300, EIN), done. |
| Home (tab Loro) | Greeting by the clock, Loro, the big talk button, a text box, example lines, "continue where you left off", account and chat buttons. |
| Talking with Loro | Full screen: idle, starting, listening, hearing (live words), thinking, speaking (his beak follows his voice; tap to cut in), done, error. Invoice/estimate choice. Sounds when the microphone opens and closes. Loro answers at once ("Dale, ya te la armo") while the invoice is worked out, asks what's missing out loud, then reads the summary while the review opens. The country persona flavours his lines. |
| Create | Thinking (rotating lines), questions (chips, free text, skip), the one-page review (kind, customer, each line with **title and detail**, quantity, price, suggested-price badge with its reason and confirm, add/remove, totals), the terms (customer details, tax, due, reminders, late fee, payment methods, document language, notes), save. Offer to keep a typed price in "Mis precios". |
| Facturas / Estimados | Numbers on top, filters, search, rows with status, loading / empty / error. |
| A document | The document, status, "seen" line, history; send by email / SMS / WhatsApp, send from my WhatsApp, copy and share link, PDF, see as the client, mark paid / unpaid, accept, convert to invoice, void. |
| Clients | List with what each owes or has paid. (A client's page is a web page.) |
| Chat with Loro | Suggestions, thinking, failed turn rolled back. |
| More | Clients, Estimador, Mis precios, Equipo, Cobros en línea, WhatsApp, Ajustes del negocio, Mi cuenta, Voz de Loro, Admin, Ayuda, language, sign out. |
| Mis precios | His price list: lines by trade, add / edit / remove, starters, "tell Loro your prices". |
| Push | Permission, token to the server, a tapped notice opens its document. |

**Shown as web pages inside the iPhone app** (signed in, the site's own bars hidden by `html.embedded`): Proyectos (the tab), a client's page, Estimador, Equipo, Cobros en línea, WhatsApp, Ajustes del negocio, Voz de Loro, Mi cuenta, Admin, Ayuda. **Android shows the same ones as web pages.**

Not in the iPhone app either (so not here): photo and plans (PDF) as a starting point, resuming half-done work, editing a saved draft, team-invite sign-ups, the first-time tour.

## 2. What the server offers

Everything in `docs/native-api-contract.md` (616 lines) plus the app endpoints (`/api/me`, `/api/app/documents`, `/api/app/documents/<id>`, `/api/app/clients`, `/api/my-prices*`) and the new sign-in routes (`/api/auth/phone/start`, `/api/auth/phone/verify`, `phoneProof` on `/api/signup` and `/api/login`). The rules the Android client follows:

- **Auth is one cookie**, `loro_session` (43 characters, 30 days). No tokens. The app keeps it encrypted with a key in the phone's keystore and sends it only to Loro's own host. A 401 `signed_out` anywhere sends the app back to the door.
- **Errors are `{ "error": code }`** with a status; 400s add `errors: ["field: message"]`; 402 = a plan limit; 501 = that service isn't connected (the app says so, never fakes); 429 `wait` carries the seconds.
- **Money is whole cents**, totals are computed by the server.
- The app identifies itself with `User-Agent: LoroNative/1 (Android)`; web pages opened inside the app carry the same mark, which is what turns on the embedded look.
- The app needs **no server change** to work. Two things do need the server later: push on Android (below) and anything not yet deployed from the sign-in work.

## 3. How Android is built and tested here

- This Mac has **no Java, no Gradle, no Android SDK** and very little disk. Nothing Android can be compiled or run locally, and nothing is installed. **GitHub Actions is the compiler**: `.github/workflows/android-native.yml` ("Android app (Compose)"), the same idea as the iPhone app's workflow.
- The project is `android/` (beside `native/`), one Gradle module, application id **`com.loroai.app`** (the same app as `mobile/android`, so it arrives as an update), version 2.0. It reuses the Gradle wrapper and Android plugin versions that `mobile/android` already builds with on GitHub (Gradle 9.8.2, AGP 9.4.1, compileSdk 37, minSdk 26). Kotlin 2.4.21, Compose BOM 2026.12.
- **Check** (every run): compile → unit tests (JUnit, plain JVM; they include decoding the server's real answers from `native/Fixtures`) → an **Android emulator on the runner** opens the debug app once per screen with sample data (`--es LoroScreen <name>`, the same trick as the iPhone build) and saves PNGs: a current phone in light and dark, and a 320 × 568 dp small phone. Artifact: `loro-android-screens`. A screen that crashes fails the run.
- **Release** (`goal: release`): also builds the signed `.aab` (for Google Play) and `.apk` (installs on a phone), with the signing secrets the current app already has. Build numbers start at 2000 so they are above anything `mobile/` used.
- How `mobile/` is released today: `.github/workflows/mobile.yml` builds a signed bundle and uploads it as an artifact; **nothing uploads to Google Play automatically** (the `.aab` is uploaded by hand in the Play Console). The new workflow does the same.
- Rules for writing screens: `android/CONVENTIONS.md`.

## 4. How the code is laid out

`android/app/src/main/kotlin/com/loroai/app/`

| Package | What (mirrors) |
|---|---|
| `kit` | Design system from the iPhone tokens: colours (light/dark), 8 type styles (Baloo 2, DM Sans, bundled), spacing, radii, motion springs, haptics; components (buttons, fields, cards, chips, pills, bars, tabs); the mascot (same pictures, same movement, number for number); icons; the embedded web page. (`LoroKit` design + components) |
| `data` | Models, money / phone / date helpers, error wording (ES/EN), `LoroService` (the server interface), `LoroApi` (OkHttp + the session cookie), the encrypted session store, `SampleService` + `Sample` (pictures and tests only), `AppModel`. (`LoroKit` models + API + app) |
| `onboarding` | Door, phone, code, email sign-in, forgot password, sign-up questions, business setup incl. trades and prices. (`LoroOnboarding`) |
| `create` | Words → questions → review → terms → saved. (`LoroCreate`) |
| `docs` | Facturas/Estimados, a document, clients, chat, More, Mis precios, web screens. (`LoroDocs`) |
| `voice` | Home, the voice screen, the voice engine (Android speech recognition on the phone, `/api/speak` for Loro's voice with the phone's own voice as fallback, earcons, the country persona). (`LoroVoice` + Home/Voice from `LoroKit`) |
| `root` | Which world shows (loading, offline, signed out, setup, in), tabs and pushed screens, the voice session joined to create, links, the demo screens for the pictures. (`LoroRoot`) |

## 5. Differences from the iPhone app, on purpose

- No "Continue with Apple" on Android (the contract says phone and email only).
- Touch targets are 48dp (Android's minimum) where the iPhone uses 44pt.
- The system back button/gesture does what each screen's own back does.
- Listening uses Android's speech recognizer, which decides the end of a sentence itself; the iPhone app uses its own silence timer. Behaviour on a real phone has to be tuned on a real phone.
- The opening story (short videos) is not on Android yet.

## 6. Push notifications on Android: not connected, and why

The server sends notifications **only to Apple** (`/api/push/register` accepts an Apple token; `lib/` sends to APNs). Android needs Google's Firebase Cloud Messaging: (1) a Firebase project for `com.loroai.app` and its `google-services.json`, (2) a server change to send through FCM and accept Android tokens. Until both exist the Android app does **not** ask for notification permission (asking for notices that can never arrive would be fake). What already works: `loroai://open/<path>` links open the right place in the app, which is what a tapped notice will use.

## 7. What the owner has to provide

1. **Nothing new for a signed build**: `ANDROID_KEYSTORE_B64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` are already in the repository's secrets (the current app's Android build used them on Dec 23).
2. To put it on phones through Google Play: upload the `.aab` from the run's artifact in the Play Console (one sign-in to Google Play Console), as with the current app.
3. Later, for push: a Firebase project (one Google sign-in) — and the server work in section 6.

## 8. Status (Dec 24, 2026)

**Built and checked on GitHub** (on `main` up to the humanized voice; the support, terms and trial work below is on branch `android-native` until Alvaro brings it over):

- The project compiles on GitHub Actions; **249 unit tests pass** (the iPhone app's checks ported: sign-up, phone sign-in, setup, prices, create rules, documents, voice wording, plus decoding the server's real answers).
- An Android emulator on the runner photographs **40 screens** on a current phone, 7 in the phone's dark mode and all 40 on a 320 × 568 dp small phone; no screen crashes. The pictures were looked at one by one: fonts, colours, the mascot, long names and big amounts, the small phone and dark mode all draw as designed.
- The **signed release build** (shrunk, signed with the existing key) installs and starts on the emulator and reaches the sign-in door by asking the live server who is here.
- **A signed-in walk-through against the live server** (`android/scripts/walk.py`, run with "walk" ticked or `[walk]` in a commit message on the branch): on the emulator the app signs in with the test account (`LORO_TEST_EMAIL` / `LORO_TEST_PASSWORD`), opens Home, Facturas, a document, Estimados, Proyectos (web page), Más, Clientes, Mis precios, Mi cuenta (web page) and the chat with the account's real data, and signs out. It only reads: nothing is sent, changed or asked of the AI. Passed on Dec 24 (run 51611336959). It also showed the app recovering from "No connection" with its own retry.
- About 20,400 lines of Kotlin in `android/app/src/main` and 4,700 lines of tests.

| Area | State |
|---|---|
| Door with the moving collage, phone number, 6-digit code, "link" case, email sign-in, forgot password | Built. Email sign-in and sign-out are proven against the live server by the walk-through; the phone code (it needs a real text message), forgot password and sign-up are not. |
| Sign-up questions (email and phone variants), plans, WhatsApp | Built |
| Business setup: business + several trades, registered, contact, state/tax, how you get paid, voice, **prices**, logo, help offers, done | Built |
| Home | Built |
| Talking with Loro: the voice screen, the engine (Android speech recognition, `/api/speak`, the phone's own voice as fallback, earcons, audio focus), the conversation joined to create, the country persona | Built. The screen is photographed in every state; **the microphone, the recognizer and the sound have never run on a real phone.** |
| Create: thinking, questions, review with each line's title and detail, terms, save, "save as my price" | Built |
| Facturas / Estimados, a document (send, share, PDF, paid, accept, convert, void), clients, chat, More, Mis precios | Built |
| Web pages inside the app (Proyectos, client page, Estimador, Equipo, Cobros en línea, WhatsApp, Ajustes, Voz de Loro, Mi cuenta, Admin, Ayuda) | Built (`WebPage`: signed in with the same session, file picking for uploads, outside links open outside). Not exercised against the live site from Android. |
| Links `loroai://open/<path>` | Built |
| Push notifications | **Not connected** (section 6) |
| The opening story (videos) | Not on Android |
| Pull to refresh | A refresh button instead |

**Loro's voice conversation made human (Dec 24, mirrors the iPhone app)**
- Every non-empty thing he says goes to `POST /api/voice/turn` with what was said, the job's transcript so far and the last 8 turns (`root/VoiceSession.kt`, `data/LoroService.kt` `voiceTurn`). Talk (`chat`, `again`) is said back and Loro listens again, without touching the job's transcript; a `job` continues with its draft (`create/CreateModel.kt` `take`). A server without the route (404 or 501) falls back to reading the words as a job with `/api/parse`, as before.
- When the draft comes with `say`, Loro says those words instead of the "Listo. Una factura para…" template; with questions, `say` replaces "Bien. <question>" for the first question only (`spokenLead`).
- "Dale, ya te la armo" is only said when the words look like a job (`CreateRules.likelyJob`: a digit, factura/invoice/estimado/estimate/presupuesto/cotización/quote, or 8+ words). The "I need a bit more" line is only for silence now.
- A reply of 170 characters or fewer is fetched from `/api/speak` and played as one piece (`voice/VoicePieces.kt`, `CreateRules.speakPieces`); only longer ones are cut by sentence.
- Unit tests: `create/VoiceTurnTest.kt`, plus the updated pieces tests. Not tested: the conversation itself needs a microphone and the deployed route, so it has never run end to end on Android.

**Support, the terms and the 14-day trial (Dec 24, mirrors the iPhone app; contract: `loro-pilot-readiness-contract.md`)**
- **Más → Soporte** is a screen of the app (`docs/SupportView.kt`, `SupportModel.kt`, `SupportLogic.kt`; `MorePaths.supportPath`). "Cuéntanos qué pasó", the chips Problema / Pregunta / Idea, a box (5 to 2,000 characters, counted the way the server counts; the counter shows from 1,800), Enviar at the bottom; under the box "Tus mensajes" from `GET /api/support` with Abierto / Respondido / Cerrado, the day, and the team's answer in green. After sending: "Recibido. Te respondemos aquí mismo." and the message joins the list at once. Each message carries `appVersion` ("2.0 (2017)"), `device` ("Google Pixel 7 · Android 15") and `screen: "Más → Soporte"` (`root/AboutThisApp.kt`).
- A message that is too short or too long never leaves the phone; `message_missing` / `message_long` are said under the box, `too_many` (10 a day) and everything else above the button, in Spanish and English. **A server without the routes (404 or 501) says "El soporte todavía no está conectado aquí. Intenta más tarde." where the list would be and above the button; the box keeps his words.** That is what the live server answers today, and the walk-through opens the screen against it.
- **Terms**: the door's line is "Al continuar aceptas los Términos y la Política de privacidad", in two rows so each name is a full tap; each opens its page inside the app (`onboarding/Legal.kt`: `/terms`, `/terms?lang=en`, `/privacy`). The same line is on the sign-up's last question, where the account is made. Más has "Preguntas frecuentes" (the old "Ayuda y soporte" page), "Términos de servicio" and "Política de privacidad" rows.
- **Plans**: the sign-up offers Loro Invoicing and Loro CRM only, each "14 días gratis, luego $49 al mes" / "$250 al mes", with the note "Sin tarjeta. Al terminar la prueba, el equipo de Loro activa tu plan; el pago con tarjeta todavía no está en la app." Invoicing is picked to begin with; "free" is never sent. `trial_over` now says to write from Más → Soporte; a trial at zero days reads "Tu prueba terminó".
- Unit tests: `docs/SupportTest.kt` (rules, the contract's JSON both ways, the model against a stand-in server including one without support), plus the plan, legal and Más cases in the existing tests.
- Checked on GitHub (run 51659907392): compiles, 230 unit tests pass, the new screens were photographed and looked at (Soporte with sample messages, the plan step, the last sign-up step, the door; phone and small phone), and the signed-in walk-through opened Más → Soporte against the live server, which has no support routes yet: the screen showed its form and "El soporte todavía no está conectado aquí. Intenta más tarde.", no crash, then signed out.
- Not tested: sending a real message and reading an answer (the routes are not deployed, and a message would reach the real team), the terms page itself (`/terms` is not deployed; what the app shows there until then was not looked at), a sign-up with the new plans, and the legal links being tapped.

**The invoice sheet in the look of the new template (Dec 25; spec: `loro-invoice-look.md`, reference: `lib/pdf.ts`)**
- The sheet on a document's page (`docs/DocPaper.kt`, its rules in `docs/PaperLogic.kt`) now follows the PDF: "Factura" / "Estimado" with "Número F-0042" and a PAGADA / ANULADA tag; the business's logo, or its initials on an ink-green tile; De / Para side by side (stacked under 300dp); the ink-green card with the amount (total plus the late charge when there is one) and the short dates; the lines under a soft header band, titles in bold when they have a detail; the sums ending in the ink-green band; then Cómo pagar, the late-charge terms, the notes and the thank-you.
- The paper has its own fixed colours (`Paper`), so it stays light in dark mode. Wording is the document's own language; the only new words are "De" / "From". The late-charge row now reads "Recargo por pago tardío" as in the PDF (it said "(hoy)" before).
- The logo comes from `GET /api/settings/logo` (`LoroService.logo()`), asked for once per document page and only when `settings.hasLogo`; without it, or if it doesn't arrive, the initials stand in.
- On a phone the quantity and price sit under each description ("2 × $175.00") with the amount at the right, as the spec allows; on a very narrow sheet the amount goes under the description beside them.
- Unit tests: `docs/PaperTest.kt` (title, tag, initials, De / Para, the card, the sums, the band, the sections, the samples add up, the logo is asked for once). Pictures: `paper`, `paper-paid`, `paper-long`, `paper-end`, `paper-long-end` on a phone and a small phone, `paper` in dark mode.
- Not tested: a real business's logo from the live server (the pictures use a drawn stand-in), and the sheet on a real phone.

**Edit, the client's phone and email, send later, follow-ups (Dec 26; contract: `loro-edit-schedule-followups-contract.md`)**
- **Editar** is on a document's page for a draft and for a sent, unpaid document (`DocsLogic.actions`, `EditLogic`). It opens the same review screen, filled in from the document (`CreateDraft.of(doc)`, `CreateStart.Editing`, `CreateModel(editing = id)`), saves with `PUT /api/documents/[id]` (`updateDocument`), and comes back to the page, which says "Guardada" and, for one already sent, "Guardada. ¿Se la mandas otra vez?". The kind can't change while editing; closing only asks when something changed.
- **The client's celular and correo** are always showing on the review screen (the company stays folded). Enviar on a document whose client has neither opens "¿A dónde se la mandamos?" (`ContactSheet`, `ContactLogic`, `PATCH …/customer` via `saveCustomerContact`) and then goes on to the send; the send sheet also has "Agregar / Cambiar su celular o correo".
- **Enviar más tarde** (`ScheduleSheet`, `LaterLogic`): a day (Hoy, Mañana, the next 12), a time in 15-minute steps with 8:00 / 12:00 / 5:00 shortcuts, and the way it goes out; `POST …/schedule` with the moment in UTC from the phone's own time zone. The page shows "Programada: mañana a las 8:00 a. m., por texto" with Cambiar and Cancelar envío (`DELETE …/schedule`); list rows carry a "Programada" tag.
- **Seguimiento automático** (`FollowUpCard`, `FollowUpLogic`): on a sent, unpaid document, a switch (`PATCH …/follow-ups`) and what Loro does next ("Loro le escribe el 3 de enero: un día antes de que venza."), from `followUps` beside `doc`. A server that doesn't send `followUps` shows no block.
- Every new call says "todavía no está disponible" on a 404 or 501 and keeps what was typed; editing a draft already works against today's server.
- Unit tests: `docs/SendLogicTest.kt` (the rules, the wording, the contract's JSON, and the page's model against a stand-in server, including one without the routes). Pictures: `document-later`, `send`, `contact`, `schedule`, `edit`.
- Not tested: any of it against the real server (the new routes aren't deployed), a real send at the scheduled time, a real follow-up.

**Job address, Loro's price guide, a longer wait in the voice turn, the camera in web pages (Dec 30; contract: `loro-address-guide-voice-contract.md`)**
- **Dirección del trabajo.** `Doc.jobAddress`, `ParsedRequest.jobAddress` and `NewDocument.jobAddress` (all "" when missing). The review screen has the field right under the client's celular and correo, with the hint for an invoice or an estimate; when it is empty and the saved client with exactly that name has an address of their own (`Customer.address` on `GET /api/customers` rows, never sent with a document), one tap fills it: "Usar la dirección de {name}: {address}" (`CreateModel.addressOffer`, `ClientAddress`). It is sent on create and on edit (always, so clearing it sends ""), cleaned like the server does (`CreateRules.address`: one line, 300 characters). The sheet shows it under PARA as "DIRECCIÓN DEL TRABAJO"; a tap opens the phone's maps (`geo:` first, Google Maps on the web otherwise). A draft or sent document without one shows a quiet "Agregar la dirección del trabajo", which opens the edit screen.
- **Guía de precios de Loro** (`POST /api/prices/guide`, `LoroService.priceGuide`; rules and words in `docs/GuideLogic.kt`, number for number `lib/price-guide.ts`). In Mis precios each group, and the common jobs, has "✦ Guía de precios de Loro": one tap asks about its jobs without a guide (the ones without a price first, 12 at most). Under each row: "✦ Lo típico: $2.50–$4.50 por pie² en MD.", the note, three amounts to tap (low, the round middle, high) that fill the price box, and a line when his price is under 60% of the low end or over 160% of the high end; one caution at the foot. On the review screen each line with 3+ letters has "✦ ¿Cuánto cobrar?" (one line, per job, with the quantity when it isn't 1); a tapped amount becomes his own typed price. A guide belongs to the job and unit (or quantity) it was asked about. A server without the route says "La guía de precios todavía no está disponible."
- **Voice.** `VoicePause.after(heard)`: 3.6 s when the thought looks unfinished (fewer than 4 words, or it ends in one of the contract's words), 2.4 s otherwise; the app's own timer applies it on every new word, and the recognizer's silence extras get 3.6 s. Android's recognizer often closes a sentence by itself sooner than that and ignores the extras, so when it does and the pause isn't used up, the turn **goes back to listening** with what was heard kept (`VoiceEngine.goOn`, `VoicePause.keepListening`; at most 8 times a turn, no sound, one retry with a fresh recognizer if it was busy). A recognizer that sends words in big pieces isn't cut off while the microphone still hears a voice. Listo still ends the turn at once; nine seconds for a first word as before.
- **Camera in web pages** (`kit/WebPage.kt`, `kit/WebFiles.kt`): when a page's input asks for a new photo (`capture` + pictures: the estimator's "Tomar una foto") the phone's camera app opens and the page gets that one photo, written to the app's shared cache folder through the FileProvider already there; inputs without capture keep the gallery picker with several at once. The app declares no camera permission, on purpose: it hands the job to the camera app, which needs none from Loro (declaring it would make Android demand it first).
- Unit tests: `voice/VoicePauseTest.kt`, `kit/WebFilesTest.kt`, `create/JobAddressTest.kt`, `docs/GuideTest.kt`. Pictures: `review-address`, `review-guide`, `prices-guide`, `document-draft` (and the address on `document`, `paper`).
- Not tested: any of it against the real server (the routes and the `jobAddress` column aren't deployed); the voice turn going back to listening on a real phone (the emulator has no speech recognition: this is the part most worth trying by hand); the camera from the estimator on a real phone; Maps opening.

**What could not be tested here, and needs a real Android phone:** signing in with a texted code and its autofill; signing up; the microphone permission, Android's speech recognition in Spanish (it varies by phone maker), the end of a spoken turn, Loro's voice and cutting in; the earcons; haptics; opening and sharing a PDF; uploads inside the embedded web pages; the back gesture everywhere; frame rate of the collage and the mascot on a cheap phone; TalkBack.

**Known limits**
- Amounts are 32-bit cents in the models (up to $21,474,836.47 per total); the create rules hold at that ceiling rather than wrap.
- `Sizes.tap` is 48dp; a few iPhone-tight rows are a little taller here.
- Some icons are the nearest Material icon to the iPhone's symbol (listed in the helpers' notes: Zelle, Venmo, check, WhatsApp).
- The phone-door error sentences live in `onboarding/PhoneSignInLogic.kt` (`DoorWords`), mirroring the iPhone wording; `data/ErrorWords.kt` has the general ones.

**Next steps**
1. Alvaro: bring `android-native` into `main` when he wants it there (one command, in the hand-over).
2. Run "Android app (Compose)" with `goal: release` → install the `.apk` from the artifact on a real Android phone → the pass listed above.
3. Push for Android (Firebase + server), then replace `mobile/android` in the Play Console with this app's `.aab`.
