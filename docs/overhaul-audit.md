# Loro AI overhaul — Phase 1 audit (Dec 23, 2026)

What was checked, what was found, and the order to fix it. Nothing in the app was changed in this phase.

## How it was checked

- **Code**: `app/globals.css` (every size, colour, radius, timing counted), all components, the voice code (`useSpeech`, `useVoice`, `VoiceMode`, `/api/transcribe`, `/api/parse`, `/api/speak`), the iPhone shell (`mobile/`).
- **Screens**: 24 screens photographed at four iPhone sizes (320, 375, 393, 430 wide) and measured by script: what runs off the side, what is too small to tap, how many type sizes and button heights each screen uses. Run it again with `UI_AUDIT=1 npx playwright test e2e/ui-audit.spec.ts`; pictures and `report.json` land in `test-results/ui-audit/`.
- **Voice speed**: real numbers from the live site's last 7 days (Vercel), not estimates.
- **Not checked**: a physical iPhone. The pictures come from a desktop browser set to iPhone sizes. Keyboard behaviour, the notch/home-bar areas, and frame rate need the Simulator and then a real phone (TestFlight).

## The one thing the brief gets wrong

The brief asks for a SwiftUI engineer. **Loro is not a SwiftUI app.** It is one web app (Next.js) shown inside a thin iPhone shell (Capacitor) that loads the live site. The same code is the website, the iPhone app and the Android app. There is no SwiftUI view to fix.

Recommendation: keep it that way and make the web app feel native (design tokens, spring motion, haptics, keyboard handling through the shell's plugins). A SwiftUI rewrite would mean a second and third codebase, months of rebuilding screens that work today, and it goes against the brief's own rule not to rewrite working code.

## What was found

### 1. No real design system (the cause of most of the "inconsistent" feeling)

| Thing | Found | Should be |
|---|---|---|
| Type sizes in use | 25 (10, 11, 12, 12.08, 12.5, 13, 13.33, 13.5, 14, 14.5, 15, 15.5, 16, 17, 18, 20, 21, 22, 24, 26, 28, 30, 31.4, 32…) | 8 named sizes |
| Button heights on screen | 36, 37, 40, 42, 44, 48, 49, 50, 54, 55 | 3 (large 52, regular 44, compact 36 with a 44 tap area) |
| Corner radii | about 30 different values | 5 |
| Colours typed by hand | 93 hex values outside the palette variables | 0 (all from the palette) |
| Animation timings | about 20 different durations/curves | 4 named speeds, 2 curves |
| `.btn` rules | defined in 3 places that fight each other (three different "pressed" effects) | 1 |
| Styles written inside components | 353 inline style blocks | close to 0 |
| Spacing | no scale; every padding is its own number | one 4-point scale |

Three different "main button" looks exist side by side: yellow with a dark outline and hard shadow (sign-up, invoice), flat yellow pill (menu), and plain white ("Nueva factura" on Clients, though it is that page's main action).

There is no support for the iPhone's text-size setting (every size is fixed in pixels).

### 2. Layout problems on real iPhone sizes

Small iPhones (SE, mini) are where it breaks:
- **Sign-up and sign-in**: the yellow mascot panel takes about 42% of the screen. On a 320-wide phone the second language choice, the password field and the main button are below the fold; with the keyboard open nothing useful is visible.
- **Voice screen**: the "Una factura va a Facturas…" line runs into the status line under it; "Loro decide" wraps to two lines in its switch.
- **Home**: the example requests slide under the "Te quedaste aquí" card.
- **Project page**: the "Margen proyectado" figure is cut off at the right edge; the bottom bar sits wrong on that page.
- **Invoice page**: "Enviar por correo" and "Enviar por mensaje (SMS)" wrap to three lines and come out different heights.
- **Lists**: a long client name breaks one word per line.

All sizes:
- **Too small to tap** (under 44 points): "English" (36), "Mostrar" (36), "← Atrás" (36), "Seguir"/"Descartar" (36), "Copiar" (36), the Factura/Estimado switch on the voice screen (30), "¿Olvidaste tu contraseña?" (21), "Cambiar la voz de Loro" (29), suggestion chips (38), and most text links in lists (20–24).
- **Bottom bar**: icons with no labels; on some pages the content shows through it.
- **Keyboard**: nothing handles it. The shell has no keyboard plugin and the pages don't react when it opens, so fields and buttons can end up under it.

No screen scrolls sideways at any size (good).

### 3. Motion

27 separate animations were added screen by screen, with about 20 different timings. Button presses behave three different ways. Haptics exist but only as one light tap on a few buttons. Reduce Motion is respected in most places, not all.

### 4. The mascot

Two versions of Loro exist: the flat logo (14 vector shapes) and the felt character (photos and short clips: hola, escribe, pagada, plus four intro clips). The felt character is what people see in sign-up and on Home.

- On Home he is a small still picture (80 points). He doesn't blink, breathe or react.
- The voice screen doesn't show him at all: it shows a yellow ball.
- Sign-up plays the same "¡Hola!" clip on every question.
- There are no clips for listening, thinking, talking or celebrating.

### 5. Voice speed (measured, live site, last 7 days, typical request)

| Step | Time |
|---|---|
| Turning your speech into words (website only; the iPhone app does this on the phone as you talk) | 1.5 s |
| Loro reading the job and building the invoice | **4.3 s** |
| Turning Loro's reply into voice | 1.1 s |
| WhatsApp voice note | 3.1 s |

So in the app, from "done talking" to hearing Loro is about **5.4 seconds, and 80% of it is one step**: building the invoice. That step is one request that returns everything at the end; nothing is shown or said while it runs. Today's change (speaking sentence by sentence) only shortened the last 1.1 seconds.

The same is true of the Loro chat: answers arrive all at once, not word by word as they are written.

### 6. Code quality

- `Creator.tsx` (Home) is 1,151 lines and holds typing, voice, review and saving in one component.
- Styling lives in one 1,178-line CSS file with very long lines plus the 353 inline blocks.
- Nothing alarming in data, sign-in or the APIs; those are left alone.

## Proposed order

**Phase 2 — Design system (first, because everything else stands on it)**
Tokens for type (8 sizes), spacing (4-point scale), radii (5), colour (palette only), motion (4 speeds, 2 curves), and one set of components: three button sizes with one pressed effect, fields, cards, chips, sheets, the bottom bar. Replace the hand-typed values screen by screen. Text sizes follow the iPhone's text-size setting.

**Phase 3 — Screens**, in the brief's order: sign-up and setup → Home → chat → voice → the rest. Each one checked at the four sizes with the audit script, with zero items left on its list.

**Phase 4 — Motion and mascot.** One motion language; haptics on presses, success and errors. Loro gets states: idle (breathing, blinking, looking around), listening, thinking, talking, celebrating. He replaces the yellow ball on the voice screen. Two ways to do it, see the open questions.

**Phase 5 — Voice speed**, measured before and after:
1. Loro answers out loud right away ("Dale, ya te la armo") from a ready-made clip, so the wait is never silent.
2. The invoice appears line by line as Loro writes it, instead of all at the end.
3. Shorter thinking for simple jobs and a cached prompt, to cut the 4.3 s itself.
4. Chat answers appear word by word.
5. OpenAI Realtime: tested side by side, not assumed. The concern is that today every price Loro writes is checked against what you actually said; a voice-to-voice model skips that check.

**Phase 6 — Testing**: the audit script at four sizes, the 72 browser tests, the iPhone Simulator for keyboard and safe areas, then a TestFlight build for a real phone.

## Open questions for Alvaro

1. Keep the app as it is built (web app inside the iPhone shell) rather than rewriting in SwiftUI?
2. Mascot states: new short clips of the felt Loro made from his existing picture (about 10 credits each, 5 clips), or animate only with code (free, but limited to breathing, tilting and bouncing the still picture)?
