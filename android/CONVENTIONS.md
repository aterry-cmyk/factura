# Building Loro's Android screens (Kotlin + Jetpack Compose) — the rules

Loro for Android mirrors the SwiftUI iPhone app in `../native` **screen for screen, state for state, word for word**. Read `../native/CONVENTIONS.md` first: every design rule there holds here. This file says how those rules are spelled in Kotlin.

## The machine

- This Mac has **no Java, no Gradle, no Android SDK**. Nothing here can compile or run Kotlin. The only compiler is GitHub Actions (`.github/workflows/android-native.yml`). So:
  - Write **conservative Kotlin and Compose**: only API you are certain exists with the exact name and parameters. When unsure between two ways, take the older, plainer one. No experimental API unless this file names it.
  - **Every file must have complete, correct imports.** A missing import is a wasted 10-minute round.
  - Read the foundation files before using them, and call them with their real parameter names (listed below, but the files are the truth).
  - Do not run `gradle`, do not install anything, do not create a Gradle wrapper.
- Never edit files outside your own package folder. If the shared code lacks something, work around it inside your package and say so in your report.
- Other sessions are editing `app/`, `components/`, `lib/`, `native/` of this repo: read them, never change them. No git commands that change anything (no add/commit/stash/checkout).

## Versions (already set in `app/build.gradle.kts`; don't add dependencies)

Kotlin 2.4, Compose BOM 2026.12 (ui/foundation/animation 1.13, material3 1.5), `material-icons-extended`, activity-compose, lifecycle-runtime-compose, kotlinx-coroutines, kotlinx-serialization-json, OkHttp 5, androidx.webkit, androidx.browser, androidx.core. minSdk 26, targetSdk 37. Tests: JUnit 4 + kotlinx-coroutines-test.

## Where things are

`app/src/main/kotlin/com/loroai/app/`
- `kit/` — the design system and shared components (package `com.loroai.app.kit`). `import com.loroai.app.kit.*`
- `data/` — models, money, error wording, the server interface, sample data, `AppModel` (package `com.loroai.app.data`). `import com.loroai.app.data.*`
- `onboarding/`, `create/`, `docs/`, `voice/`, `root/` — the screens, one package each, mirroring `LoroOnboarding`, `LoroCreate`, `LoroDocs`, `LoroVoice` (+ Home and the voice screen from LoroKit/Features), `LoroRoot`.
- Unit tests: `app/src/test/kotlin/com/loroai/app/<package>/…Test.kt` (JUnit 4: `import org.junit.Test`, `import org.junit.Assert.*`). Server fixtures: `app/src/test/resources/fixtures/*.json`.

## The design system in Kotlin (use it, don't restyle it)

| SwiftUI | Compose here |
|---|---|
| `Palette.ink` … | `Palette.ink`, `.page`, `.surface`, `.surfaceSoft`, `.muted`, `.line`, `.sunSoft`, `.green`, `.greenSoft`, `.warn`, `.warnSoft`, `.bad`, `.badSoft` (composable getters: light/dark), and fixed `Palette.forest`, `.forestSoft`, `.sun`, `.sunDeep`, `.leaf`, `.crest`, `.sky`, `.onForest`, `.onForestMuted`. **Never** `Color(0x…)`, `Color.White/Black`, `MaterialTheme.colorScheme` in a screen. `Color.Transparent` is fine. Because the dynamic ones are `@Composable` getters, read them in composable code (not inside `Canvas {}`/`drawBehind {}` lambdas: read into a `val` first). |
| `.loroText(.title, color:)` | `LoroText(text, TypeStyle.Title, color = Palette.ink, modifier = …, maxLines = …, align = TextAlign.Center, weight = FontWeight.SemiBold, shrink = true)`. Styles: `Display, Title, Heading, Figure, BodyStrong, Body, Support, Caption`. `shrink = true` = one line that gets smaller before it is cut (`lineLimit(1).minimumScaleFactor`). **Never** `Text(…)` from material3 and never a font size of your own. For a text field's style use `TypeStyle.Body.textStyle`. |
| `Space.md`, `Radius.lg`, `Size.tap` | `Space.xxs/xs/sm/md/lg/xl/xxl/xxxl/screen/card`, `Radius.sm/md/lg/xl/pill`, `Sizes.tap/buttonLarge/button/buttonCompact/field/icon/column` (all `Dp`). Shapes: `RoundedCornerShape(Radius.lg)`. No magic numbers for padding, spacing or corners. |
| `LoroButton(title, kind:, size:, fill:, busy:)` | `LoroButton(title, onClick = {…}, modifier, kind = ButtonKind.Primary|Strong|Quiet|Danger, size = ButtonSize.Large|Regular|Compact, fill = true, busy = false, enabled = true, icon = LoroIcon.X)`. One Primary per screen. |
| `IconButton("xmark", label:, look:)` | `LoroIconButton(LoroIcon.Close, label = "Cerrar", onClick = {…}, modifier, look = IconLook.Plain|Surface|Sun|Forest, diameter = 44.dp, enabled = true)` |
| `Chip(title, on:)` | `Chip(title, onClick = {…}, modifier, on = false)` |
| `.buttonStyle(PressScale())` | `Pressable(onClick = {…}, modifier, enabled = true, amount = 0.96f, tapFeel = true, alignment = Alignment.Center) { content }` — wrap any other tappable thing in it. Never a bare `Modifier.clickable` on something visible. |
| `Card(.surface) { }` | `Card(modifier, tone = CardTone.Surface|Forest|Soft|Sun, padding = Space.card) { /* ColumnScope */ }` (always full width) |
| `LoroField(label, text:, placeholder:, kind:, error:)` | `LoroField(label, value, onValueChange = {…}, modifier, placeholder = "", kind = FieldKind.Text|Email|Phone|Password|NewPassword|Number|Name|Code, error = null, lines = 1, enabled = true, focusRequester = null, leading = null, onSubmit = null)` |
| `StatusPill`, `SectionLabel`, `StepProgress`, `ChoiceRow` | `StatusPill(text, tone = PillTone.Neutral|Good|Wait|Bad)`, `SectionLabel(text)`, `StepProgress(step, of)`, `ChoiceRow(title, on, onClick = {…}, modifier, detail = null, leading = null)`; also `Hairline()`, `LoroSpinner()` (the loading ring). |
| `Screen { }` | `Screen { /* BoxScope */ }` — root of every screen: page colour, safe areas **and the keyboard** (content shrinks above it), readable column. Inside it `LocalCompact.current` is true on a short screen. Nested `Screen`s are safe. |
| `TopBar`, `WizardBar`, `TabBar` | `TopBar(title) { /* RowScope: trailing buttons */ }`, `BackBar(title, onBack = {…}, backLabel = "Atrás") { trailing }` (a pushed screen's top), `WizardBar(step, of, canGoBack, onBack = {…}, backLabel, trailingTitle = null, onTrailing = {})`, `TabBar(tab, onTab = {…}, es = true)` with `Tab.Loro|Invoices|Projects|More`. |
| `Mascot(.thinking, size: 120)` | `Mascot(LoroMood.Thinking, size = 120.dp, modifier, frozenAt = null)`, `MascotBadge(mood, diameter = 120.dp)`. Moods: `Idle, Hello, Attentive, Curious, Excited, Listening, Thinking, Talking(level), Celebrating, Sorry`. Never another character, never an emoji in his place, never his picture in a white box. Drawables: `R.drawable.loro_hola`, `loro_habla`, `loro_escribe`, `loro_pagada` (transparent cut-outs). |
| SF Symbols | `LoroGlyph(LoroIcon.Mic, tint = Palette.ink, size = Sizes.icon, label = null)`. Only names that exist in `kit/Icons.kt` (read it). Need another? Pick the nearest existing one and list it in your report. **Never** `Icons.…` directly. |
| `Motion.press/.quick/.move/.lively`, `.motion(_:value:)` | `animateFloatAsState(x, Motion.move(), label = "…")`, `animateDpAsState`, `animateColorAsState` with `Motion.press()/quick()/move()/lively()`. Steps: `AnimatedContent(targetState = step, transitionSpec = { Motion.step(forward) }, label = "step") { … }`; crossfade: `Motion.fade()`. Arriving/leaving: `AnimatedVisibility(visible, enter = Motion.riseIn(), exit = Motion.riseOut())` or `popIn()/popOut()`. Lists arriving: `Modifier.arrives(index, shown)`. Endless decoration must stop when `LocalReduceMotion.current` is true. No one-off `tween(370)`. |
| `Haptic.success()` | `val haptics = rememberHaptics()` then `haptics.tap()/select()/mic()/success()/warning()/error()` (buttons and chips already do tap/select). |
| `Words(lang)` | `val w = Words(lang); w("Enviar", "Send")`; `w.error(throwable)`, `w.message(code)`, `w.fieldError(raw)`. `Lang.ES/EN` (`.raw`), `DocKind.INVOICE/ESTIMATE`, `DocStatus.DRAFT/SENT/PAID/VOID/ACCEPTED`, `PriceSource.SAID/CATALOG/SUGGESTED/TYPED`, `PriceUnit.JOB/HOUR/DAY/SQFT/LF/ROOM/EACH` (`.per(lang)`, `.label(lang)`). |
| `Money.format`, `Phone`, `Email`, `Dates`, `Greeting` | same names in `data/Money.kt`, `data/Basics.kt` (plus `Phone.typing(text)` for "(703) 555-01" as he types). |
| `WebPage(path:, web:, lang:)` | `WebPage(path, web = app.service.web, lang)` |

Layout notes:
- Scrolling content: `Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()))` or `LazyColumn`; the main action stays put below it in the same `Column` (`Modifier.weight(1f)` on the scroller). The keyboard never covers it because `Screen` shrinks with the keyboard.
- Works from 320dp wide × 568dp tall up to tablets. Long names and big amounts must fit (`shrink = true` or wrapping). Money right-aligned in rows.
- Every tappable thing is at least 48dp (`Sizes.tap`); the components already are.
- System pieces you may use from material3, because Loro has none of its own: `AlertDialog`, `ModalBottomSheet` (with `containerColor = Palette.surface`), `DatePicker`/`DatePickerDialog`, `Switch` (with Loro colours), `DropdownMenu`. Mark the function `@OptIn(ExperimentalMaterial3Api::class)` where the compiler would require it (ModalBottomSheet, DatePicker). Say in your report which you used.
- The system back button/gesture: every pushed screen, sheet and wizard step handles it with `BackHandler(enabled = …) { … }` (`androidx.activity.compose.BackHandler`), doing what its on-screen back does.

## State and the server

- A screen's logic lives in a plain Kotlin class in the same package (the Swift `@Observable` model): fields are Compose state (`var x by mutableStateOf(…)`, with `import androidx.compose.runtime.getValue/setValue/mutableStateOf`), so reading them redraws. **No Android imports in a model** (no Context, no Log): it must run in a plain JUnit test.
- Anything that calls the server is a `suspend fun` on the model; the composable launches it: `val scope = rememberCoroutineScope()` … `scope.launch { model.send() }`, or `LaunchedEffect(Unit) { model.load() }`. Models never create their own coroutine scope.
- Keep a model across redraws with `remember { … }` (or take it as a parameter). No singletons, no `ViewModel`, no dependency injection.
- Only `LoroService` (`data/LoroService.kt`) talks to the server; never OkHttp or URLs in a screen. Errors are `ApiError(code, status, errors, wait)`; turn one into a sentence with `app.handle(e)` (also handles being signed out) or `Words(lang).error(e)`. Catch `ApiError` (and nothing broader) around service calls.
- `AppModel` (`data/AppModel.kt`): `app.service`, `app.me`, `app.lang` (settable), `app.words`, `app.phase`, `suspend app.refresh()`, `suspend app.signOut()`, `app.handle(e)`, `app.update { me -> me.copy(…) }`.
- Models are immutable data classes: change them with `.copy(…)`.
- The app **never fakes**: no placeholder data in a real path, no pretending something was sent. `Sample` / `SampleService` (`data/SampleService.kt`) are only for demo screens and tests.
- Pure logic (rules, wording, formatting) goes in plain functions/objects with no Compose, each ported together with its checks from `../native/Sources/LoroChecks/*.swift` into JUnit tests. Port **all** of your module's checks.

## Words

Spanish first, English second, exactly the iPhone app's wording (copy the strings from the Swift files; the source of truth for existing screens is `../docs/native-api-contract.md`). Sentence case, warm, plain. No emoji in the UI.

## What "done" means for your report

List the files you wrote; give the **exact public signatures** another package needs to use your screens and models (the root is wired from your report); say which iPhone screens/states you ported and anything you left out and why; list every API you were not fully sure of (so the first compile errors can be found fast); list anything the foundation lacks.
