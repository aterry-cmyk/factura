# Building Loro's SwiftUI screens — the rules

Read this, then read the files it names, before writing a screen. The point of this rebuild is that every screen looks and feels like one product; the way to get there is that **no screen invents anything**.

## The machine

- This Mac has **no Xcode** and very little free disk. There is no Simulator. Never try to install Xcode, never `xcodebuild`.
- `cd ~/factura/native`. Build only your module: `swift build --target <YourModule>`. Another build may be running: SwiftPM waits for it ("Another instance of SwiftPM is already running…"), that's normal; just wait. Never use `--scratch-path` (disk) and never delete `.build`.
- If the build reports an error in a file that isn't yours (another module, being written by someone else right now), ignore it and build your own target again; only your target's errors are yours.
- Code runs on iOS 17+ and must also compile on macOS 14 (that's how it's checked here). Wrap iOS-only API in `#if os(iOS)` (UIKit, `keyboardType`, `textInputAutocapitalization`, `navigationBarTitleDisplayMode`, `fullScreenCover`, haptics…). Keep those blocks tiny and simple, because nothing here can compile them: prefer API that exists on both. `LoroField` already handles keyboards per kind.
- No third-party packages. No `XCTest`/`Testing` (they need Xcode): unit checks go in `Sources/LoroChecks/` as plain `check(...)` calls in a new file with a top-level function you call from `main.swift`.

## The design system (use it, don't restyle it)

Read `Sources/LoroKit/Design/*.swift` and `Sources/LoroKit/Components/*.swift` in full. Then:

- **Colour**: only `Palette.*`. Never `Color(red:…)`, `.blue`, `Color(hex:)`, or `.white`/`.black` (except inside a component that already does it).
- **Type**: only `.loroText(.display | .title | .heading | .figure | .bodyStrong | .body | .support | .caption, color:)` or `.font(.loro(...))`. Never `.font(.system(...))` for words (SF Symbols icons may use `.font(.system(size:weight:))`). One `.display` per screen at most.
- **Space**: only `Space.*` for padding and spacing; `Space.screen` for a screen's side margins; `Radius.*` for corners; `Size.*` for control sizes. No magic numbers for these. (A specific illustration or avatar size is fine.)
- **Buttons**: `LoroButton(title, kind:, size:, fill:, busy:)`. One `.primary` per screen (the main action, usually pinned at the bottom with `.safeAreaInset(edge: .bottom)`). Second strong action `.strong`; everything else `.quiet`; destructive `.danger`. Round icon buttons: `IconButton`. Small choices: `Chip`. Big choices in a list: `ChoiceRow`. Any other tappable thing uses `.buttonStyle(PressScale())`.
- **Every tappable thing is at least 44 × 44 points** (`Size.tap`). The components already are.
- **Fields**: `LoroField(label, text:, placeholder:, kind:, error:)`. Errors appear under the field, in words, from `Words.error(_:)` / `Words.message(for:)`.
- **Surfaces**: `Screen { }` as the root of every screen (gives the page colour, the readable column, and the `compact` environment flag for short screens). `Card(.surface | .forest | .soft | .sun)`. `StatusPill`. `SectionLabel`. `TopBar`. `WizardBar` + `StepProgress` for a set of questions. `QuestionStep` (in `Features/Onboarding/WelcomeView.swift`) is the scaffold for one question with Loro reacting at the top and the Next button pinned above the keyboard.
- **Loro**: `Mascot(mood, size:, frozenAt:)` and `MascotBadge(mood, diameter:, frozenAt:)`. Give him the mood that fits what is happening (`.attentive` while someone types a name, `.curious` for a question he's curious about, `.excited`/`.celebrating` for good news, `.thinking` while waiting on the server, `.sorry` on an error). Never the same mood on every step of a flow. Never draw another character or use an emoji in his place.
- **Motion**: only `Motion.press | .quick | .move | .lively`, via `.motion(_:value:)` (it respects Reduce Motion) or `withAnimation(Motion.move)`. Transitions: `.step`, `.stepBack`, `.rise`, `.pop`. Lists that arrive: `.arrives(index, shown:)`. No `.animation(.easeInOut(duration: 0.37))` one-offs, no endless decoration.
- **Haptics**: `Haptic.tap()` is already in the buttons. Call `Haptic.success()` when something is saved/sent, `Haptic.warning()`/`.error()` when something is refused, `Haptic.select()` on a choice.
- **Words**: Spanish first, English second, through `Words`: `let w = Words(lang)` then `w("Enviar", "Send")`. The exact wording for existing screens is in `docs/native-api-contract.md` (taken from the web app): use it. Sentence case, warm, plain. No emoji in the UI.

## Layout rules that the audit found broken on the web (don't repeat them)

- Works at 320 × 568 (iPhone SE) through 430 × 932. Nothing clipped, nothing running off the side, no text over text. Long names (“María Fernanda Rodríguez-Castellanos · Restaurante La Esquina del Sabor”) and big amounts ($1,250,000.00) must fit: `lineLimit` + `minimumScaleFactor` for one-liners, or wrap properly.
- Read `@Environment(\.compact)` and tighten the biggest pieces on short screens rather than pushing the main button off the bottom.
- Content scrolls (`ScrollView` + `.scrollBounceBehavior(.basedOnSize)`), the main action stays put (`.safeAreaInset(edge: .bottom)`), so the keyboard never covers it.
- No fixed widths that assume a screen size. No `GeometryReader` unless needed.
- Money right-aligned in rows; `.monospacedDigit()` isn't available on the custom fonts, so don't rely on it.
- Dark mode must look right too (the palette handles it if you only use `Palette`).
- Loading: show the screen's shape with `ProgressView().tint(Palette.sunDeep)` or Loro `.thinking`; never a blank page. Empty: Loro + one sentence + the action. Error: the sentence from `Words.error`, and a way to retry.

## State and the server

- Screens take what they need as values/bindings plus closures, or an `@Observable @MainActor` model class in the same folder that holds a `LoroService` (`Sources/LoroKit/API/LoroAPI.swift`) and is created with `SampleService()` for pictures. Don't use singletons or `@EnvironmentObject`.
- Never call URLSession directly; never build URLs by hand. If you need a call that `LoroService` lacks, say so in your final report instead of adding it (the protocol is shared).
- `AppModel` (`Sources/LoroKit/App/AppModel.swift`) holds who is signed in (`me`, `lang`, `phase`); call `app.handle(error)` to turn an error into a sentence (it also handles being signed out).
- The app **never fakes**: no placeholder data in a real code path, no pretending something was sent. `Sample`/`SampleService` are only for galleries.
- Everything other modules need must be `public` (types, `init`s, view `body`).

## Pictures: how you check your own work

- Add every screen, in each important state (empty, filled, error, loading where it matters), to your module's gallery in `Sources/Shots<Module>/main.swift` as `Shot("NN-name", dark: true|false) { YourView(...) }`. Pass `frozenAt: Shots.t` to anything that takes it so Loro holds still.
- Run `swift run Shots<Module> shots/<module>` (PNG per screen per device: `se`, `mini`, `16`, `max`, plus `16-dark` when `dark: true`).
- **Look at them** with the Read tool — at least every screen at `se` and `16`, and one dark. Fix what's wrong and run again. A screen isn't done until its `se` picture has nothing clipped, overlapping or cramped, and its `16` picture looks like the same product as `shots/01-welcome--16.png`, `shots/11-home-resume--16.png`, `shots/20-voice-listening--16.png` and `shots/90-system--16.png` (run `swift run LoroShots shots` if those aren't there). Compare against those before you start.
- The pictures are the Mac drawing the same SwiftUI, so a few system things differ from an iPhone (a `Picker`, `DatePicker` or `Toggle` looks Mac-like; the keyboard never shows; `TextField` focus rings). Prefer Loro's own components over system controls where one exists; where you do use a system control (a date wheel), say so in your report.

## What "done" means for your report

Say what you built, list the files, say exactly what you looked at (which pictures, which sizes), what you could not verify here (anything iOS-only, anything needing a real phone), and anything the shared code lacks that you worked around.
