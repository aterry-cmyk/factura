# Loro for iPhone in SwiftUI — plan and status

Decided by Alvaro on Dec 23, 2026: rebuild the iPhone app in SwiftUI and do everything in `docs/overhaul-audit.md`. The web app stays as it is (it is also the website and the Android app) and remains the server.

## How it is built

- `native/` is a Swift package. Read `native/CONVENTIONS.md` before touching a screen.
- This Mac has **no Xcode** (and about 2 GB of free disk, so none can be installed). Everything compiles here as a Mac build: `cd native && swift build`.
- `swift run LoroChecks` runs the unit checks (659 today). XCTest needs Xcode, so they are plain assertions. They include decoding the server's real answers (`native/Fixtures/*.json`, written by the web app's own test `e2e/native-api.spec.ts`) into the app's models.
- `swift run LoroShots shots`, `ShotsOnboarding shots/onboarding`, `ShotsCreate shots/create`, `ShotsDocs shots/docs`, `ShotsRoot shots/root` draw every screen in every important state to PNG at four iPhone sizes (320, 375, 393, 430 wide; dark mode at 393). It is the Mac's drawing of the same SwiftUI code: good for layout, type, colour and proportions; it does not show the keyboard, real safe areas, sheets, system pickers or frame rate.
- The iPhone app is `native/App/` (entry point, icon, launch screen, permissions) + `native/project.yml` (XcodeGen). It is built on GitHub by `.github/workflows/ios-native.yml` ("iPhone app (SwiftUI)"): `check` compiles for iPhone, runs the checks and saves real iPhone Simulator pictures as an artifact; `testflight` also uploads. Same bundle id `com.loroai.app`, version 2.0, so it arrives as an update to the current app. The Capacitor app in `mobile/` stays until this replaces it.
- Code inside `#if os(iOS)` has never been compiled (it can't be here). The first GitHub `check` run is where that happens; expect a round of small fixes.

## Modules

| Module | What |
|---|---|
| `LoroKit` | Design system (tokens, 8 type styles, motion, haptics), components, the mascot, models, the server client (`LoroAPI`, the `LoroService` protocol, `SampleService` for pictures), `AppModel`, Welcome, Home, the Voice screen, `WebPage` |
| `LoroOnboarding` | Sign in, forgot password, sign-up questions, business setup questions |
| `LoroCreate` | `CreateModel` (words → questions → draft → saved), thinking, questions, the one-page review, the terms sheet |
| `LoroDocs` | Facturas/Estimados, a document's page with sending, clients, chat with Loro, More, `WebScreen` |
| `LoroVoice` | `VoiceEngine`: microphone, Apple's speech recognition on the phone, Loro's voice sentence by sentence with cutting in |
| `LoroRoot` | `LoroRootView`/`RootView` (which world shows), `MainView` (tabs, pushes, the voice → review cover), `VoiceSession` (voice joined to create), `PushCenter`, `DemoScreen` (sample screens for the GitHub pictures) |

## What is native and what is still a web page

Native: welcome, sign in, forgot password, sign up, business setup, Home, talking with Loro, questions, review and save, Facturas, Estimados, a document's page (send by email/SMS/WhatsApp, share link, PDF, mark paid, accept, convert, void, history), clients list, chat with Loro, More, language switch, sign out, push notifications.

Web page inside the app, signed in, with the site's own bars hidden (`html.embedded`, added when the browser signature contains `LoroNative/`): Proyectos (the tab), a client's page, Estimador, Precios, Equipo, Cobros en línea, WhatsApp, Ajustes del negocio, Voz de Loro, Mi cuenta, Admin, Ayuda.

Not built natively yet: photo and plans (PDF) as a starting point, resuming work left half done (the server call to save it isn't in `LoroService`), editing a saved draft, invited/team sign-ups, the first-time tour.

## Server additions (in the web app; NOT deployed yet)

- `GET /api/me`, `GET /api/app/documents`, `GET /api/app/documents/[id]`, `GET /api/app/clients` (`lib/app-api.ts`, `lib/doc-events.ts`).
- The embedded look for web pages inside the app (`lib/embedded.ts`, `app/layout.tsx`, `app/globals.css`).
- `LORO_PARSE_EFFORT=low|medium|high` (off unless set): how hard the model thinks per job, for measuring voice speed.
- The native app cannot sign in to anything until these are deployed.

## Voice speed (Phase 5)

Measured on the live site, Dec 16–23: speech to words 1.5 s (website only), building the invoice 4.3 s, Loro's voice 1.1 s.

Done in the native app:
- Listening is Apple's recognizer on the phone: no upload, no wait before or after recording.
- Loro answers out loud the moment the person stops ("Dale, ya te la armo."), from a clip fetched when the voice screen opens, while the invoice is being worked out.
- His summary plays sentence by sentence, and the review opens while he is still talking.

Still to do, each needing real (billed) requests to measure: lower `LORO_PARSE_EFFORT` and compare speed and correctness on real jobs; the invoice appearing line by line; chat answers streamed word by word; a side-by-side test of OpenAI Realtime.

## Mascot

His pictures are cut out of the existing ones (`native/Sources/LoroKit/Resources/Media`). One new picture was made from the original with his beak open (`loro-habla.png`, 1 Higgsfield credit): it lines up with the original, so his beak opens and closes with his own voice. A "listening" pose (wing to the ear) was also made but is not used: his crest and stance differ slightly from the original; it is in the scratch folder for Alvaro to judge.

## Since the first plan (Dec 23–24)

Shipped to TestFlight (builds 5–9): the fix for the blank cover after tapping the microphone, the opening story, several trades at setup, earcons, Loro's voice and wording by country (`LoroVoice/Persona.swift`, the same table as `lib/persona.ts`), Mis precios (`LoroDocs/MyPricesView`, the setup's prices step, "Guardar como mi precio"), and each invoice line's professional title + detail (`LineItem.detail`, shown in the review and on the document).

Built, not yet on a phone (Dec 24):
- **New sign-up / sign-in**: Apple (iPhone only), phone with a code by text, or email. Contract and design: `loro-signin-contract.md` in the shared notes folder. Server: `lib/phone-auth.ts`, `lib/apple-auth.ts`, `app/api/auth/*`, `signUp` with a proof instead of a password; migration `20261224180000_phone_apple_signin.sql` (NOT applied to production until Alvaro says yes). The TestFlight workflow switches "Sign in with Apple" on for `com.loroai.app` through App Store Connect before exporting.
- **Mascot pictures**: the pale smudge under his feet (the floor shadow photographed on white) is now a real soft shadow in the four cutouts, here and in `public/brand/`.
- **Opening story clips**: call, type and cash are HEVC with transparency (`intro-*.mov`, made from the original `.mp4` by cutting the white background out of every frame) with transparent `.png` first frames; they sit on a sun-coloured tile. The flying clip is a whole scene and stays `.mp4`. Not seen playing on a phone yet: the transparency was checked with Apple's decoder on the Mac only.

Loro on WhatsApp (server only, live since Dec 24): he reads what a message means before treating it as a job, remembers the last messages, and changes a draft on request. Notes: `loro-conversation-and-invoice-wording.md` in the shared notes folder.

The native Android app is being built in `android/` by its own session (`docs/android-plan.md`).

## Next steps

1. Alvaro: deploy the web app (server additions), push to GitHub.
2. Run "iPhone app (SwiftUI)" → `check`; fix whatever the first iPhone compile reports; look at the Simulator pictures.
3. `testflight`, then a pass on a real phone: keyboard, sheets, date wheel, PhotosPicker, microphone and speech permissions, voice end to end, push.
4. Voice speed measurements; photo/plans; resume; then rebuild the web-page sections natively, Proyectos first.
5. The voice screen still answers "No te entendí" to a thank-you: `/api/parse` now returns `{ error: "not_understood", reply }` when the words weren't a job, and the app should say `reply` instead.
