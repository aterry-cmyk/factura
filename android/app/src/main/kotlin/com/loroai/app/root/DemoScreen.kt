package com.loroai.app.root

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import com.loroai.app.create.CreateDraft
import com.loroai.app.create.CreateFlow
import com.loroai.app.create.CreateOutcome
import com.loroai.app.create.CreateStart
import com.loroai.app.create.CreateModel
import com.loroai.app.create.CreatePhase
import com.loroai.app.create.QuestionsScreen
import com.loroai.app.create.TermsScreen
import com.loroai.app.create.ThinkingScreen
import com.loroai.app.data.AppModel
import com.loroai.app.data.DocKind
import com.loroai.app.data.Lang
import com.loroai.app.data.Sample
import com.loroai.app.docs.ChatModel
import com.loroai.app.docs.ChatView
import com.loroai.app.docs.ClientsModel
import com.loroai.app.docs.ClientsView
import com.loroai.app.docs.DocumentModel
import com.loroai.app.docs.DocumentView
import com.loroai.app.docs.DocumentsModel
import com.loroai.app.docs.DocumentsView
import com.loroai.app.docs.MoreView
import com.loroai.app.docs.MyPricesModel
import com.loroai.app.docs.MyPricesView
import com.loroai.app.docs.SupportModel
import com.loroai.app.docs.SupportView
import com.loroai.app.onboarding.DemoSetup
import com.loroai.app.onboarding.DemoSignup
import com.loroai.app.onboarding.OnboardingDemo
import com.loroai.app.onboarding.SetupStep
import com.loroai.app.onboarding.SignupStep
import com.loroai.app.kit.ButtonKind
import com.loroai.app.kit.ButtonSize
import com.loroai.app.kit.Chip
import com.loroai.app.kit.FieldKind
import com.loroai.app.kit.LoroButton
import com.loroai.app.kit.LoroField
import com.loroai.app.kit.LoroText
import com.loroai.app.kit.Palette
import com.loroai.app.kit.PillTone
import com.loroai.app.kit.Screen
import com.loroai.app.kit.Space
import com.loroai.app.kit.StatusPill
import com.loroai.app.kit.StepProgress
import com.loroai.app.kit.Tab
import com.loroai.app.kit.TypeStyle
import com.loroai.app.voice.HomeActions
import com.loroai.app.voice.HomeState
import com.loroai.app.voice.HomeView
import com.loroai.app.voice.VoiceActions
import com.loroai.app.voice.VoicePhase
import com.loroai.app.voice.VoiceState
import com.loroai.app.voice.VoiceView

// One screen with sample data, chosen by the launch extra `LoroScreen <name>` (test builds only).
// The GitHub build uses it to take pictures on a real Android emulator; it is never reached in
// normal use. Loro holds still (`frozenAt`) where a screen allows it, so pictures can be compared.

private const val T = 1.3

@Composable
fun DemoScreen(name: String, app: AppModel) {
  val service = app.service
  val lang = Lang.ES
  val explain: (Throwable) -> String = { app.handle(it) }
  when (name) {
    "home" -> DemoHome()
    // The real signed-in app, opening its full-screen cover the way a tap does.
    "main-review" -> MainView(app, autoOpen = "review")
    "main-voice" -> MainView(app, autoOpen = "voice")
    "thinking" -> ThinkingScreen(words = Sample.transcript, lang = lang, stopped = null, notice = "", onRetry = {}, onByHand = {}, onClose = {})
    "questions" -> {
      val model = remember {
        CreateModel(service, Sample.settings, lang, draft = CreateDraft(Sample.settings, lang).applied(Sample.parsed, null), phase = CreatePhase.Questions, questions = Sample.parsed.questions)
      }
      QuestionsScreen(model = model, onClose = {})
    }
    "review" -> {
      val summary = "Listo. Una factura para María: pintura interior de sala y comedor, \$450; materiales, \$120, precio sugerido. Total: \$570. Revisa los precios sugeridos antes de seguir."
      val model = remember {
        CreateModel(service, Sample.settings, lang, draft = CreateDraft(Sample.settings, lang).applied(Sample.parsed, null).copy(transcript = Sample.transcript), summary = summary)
      }
      CreateFlow(model = model, start = CreateStart.Outcome(CreateOutcome.Ready(summary)), onSaved = {}, onClose = {})
    }
    "review-terms" -> {
      val model = remember { CreateModel(service, Sample.settings, lang, draft = CreateDraft(Sample.settings, lang).applied(Sample.parsed, null)) }
      TermsScreen(model = model, onDone = {})
    }
    "voice-listening" -> VoiceView(
      state = VoiceState(phase = VoicePhase.Hearing, heard = "Factura para María por pintar la sala y el comedor, cuatrocientos cincuenta", level = 0.7),
      onKind = {}, actions = VoiceActions(), frozenAt = T,
    )
    "voice-speaking" -> VoiceView(
      state = VoiceState(phase = VoicePhase.Speaking, heard = "Factura para María", reply = "Listo. Una factura para María: pintura de sala y comedor, \$450. Total: \$450.", level = 0.6),
      onKind = {}, actions = VoiceActions(), frozenAt = T,
    )
    "documents" -> DemoTabs(Tab.Invoices) {
      val model = remember { DocumentsModel(service = service, lang = lang, explain = explain, preloaded = Sample.list) }
      DocumentsView(model = model, onOpen = {}, onCreate = {})
    }
    "estimates" -> DemoTabs(Tab.Invoices) {
      val model = remember { DocumentsModel(service = service, lang = lang, explain = explain, preloaded = Sample.list, kind = DocKind.ESTIMATE) }
      DocumentsView(model = model, onOpen = {}, onCreate = {})
    }
    "document" -> {
      val model = remember { DocumentModel(id = Sample.detail.doc.id, service = service, lang = lang, explain = explain, detail = Sample.detail) }
      DocumentView(model = model, onBack = {}, onOpen = {}, onOpenWeb = {})
    }
    // A sent invoice with a send scheduled and Loro's follow-ups planned; the sheets around sending; editing.
    "document-later" -> DemoDocument(app, Sample.detailScheduled)
    "send" -> DemoDocument(app, Sample.detail, open = "send")
    "contact" -> DemoDocument(app, Sample.detailNoContact, open = "contact")
    "schedule" -> DemoDocument(app, Sample.detail, open = "schedule")
    "edit" -> {
      val model = remember {
        CreateModel(service, Sample.settings, lang, draft = CreateDraft.of(Sample.detail.doc), editing = Sample.detail.doc.id)
      }
      CreateFlow(model = model, start = CreateStart.Editing, onSaved = {}, onClose = {})
    }
    // The review page further down: the job's address with the client's own offered, and Loro's
    // price guide under a line.
    "review-address" -> DemoReview(app, downDp = 330, guide = false)
    "review-guide" -> DemoReview(app, downDp = 760, guide = true)
    // "Mis precios" after a tap on each group's guide button.
    "prices-guide" -> {
      val model = remember { MyPricesModel(service = service, lang = lang, explain = explain, preloaded = Sample.prices) }
      androidx.compose.runtime.LaunchedEffect(Unit) {
        model.setLine("p1") { it.copy(price = "1") }
        for (group in model.groups) model.askGuide(group.id)
        model.askGuide(MyPricesModel.COMMON)
      }
      MyPricesView(model = model, onBack = {})
    }
    // A draft with no job address yet: the quiet way to add one.
    "document-draft" -> DemoDocument(app, Sample.detailNoContact)
    // The sheet alone, top to bottom, in its different states.
    "paper" -> DemoPaper(Sample.detailLate, logo = true)
    "paper-paid" -> DemoPaper(Sample.detailPaid)
    "paper-long" -> DemoPaper(Sample.detailLong)
    // The same sheets from their last line up: the sums, the band, how to pay, the thank-you.
    "paper-end" -> DemoPaper(Sample.detailLate, logo = true, end = true)
    "paper-long-end" -> DemoPaper(Sample.detailLong, end = true)
    "clients" -> {
      val model = remember { ClientsModel(service = service, lang = lang, explain = explain, clients = Sample.clients) }
      ClientsView(model = model, onBack = {}, onOpenWeb = {}, onCreate = {})
    }
    "chat" -> {
      val model = remember { ChatModel(service = service, lang = lang, explain = explain, turns = Sample.chat, suggestions = Sample.suggestions) }
      ChatView(model = model, onClose = {})
    }
    "prices" -> {
      val model = remember { MyPricesModel(service = service, lang = lang, explain = explain, preloaded = Sample.prices) }
      MyPricesView(model = model, onBack = {})
    }
    "support" -> {
      val model = remember {
        SupportModel(
          service = service, lang = lang, explain = explain, appVersion = AboutThisApp.version(), device = AboutThisApp.device(),
          preloaded = Sample.tickets, now = { java.time.Instant.parse("2026-12-24T18:00:00Z") },
        )
      }
      SupportView(model = model, onBack = {})
    }
    "more" -> DemoTabs(Tab.More) { MoreView(app = app, onClients = {}, onOpenWeb = {}, onSignOut = {}) }
    "system" -> SystemSheet()
    "signup-plan" -> DemoSignup(service = service, lang = lang, step = SignupStep.PLAN, frozenAt = T)
    "signup-last" -> DemoSignup(service = service, lang = lang, step = SignupStep.WHATSAPP, frozenAt = T)
    "setup-voice" -> DemoSetup(service = service, lang = lang, step = SetupStep.VOICE, frozenAt = T)
    "setup-place" -> DemoSetup(service = service, lang = lang, step = SetupStep.PLACE, frozenAt = T)
    else -> {
      // The signed-out and setup screens ("door", "phone", "code", "signin", "signup-name", "setup-…").
      val shown = OnboardingDemo(name = name, service = service, lang = lang, frozenAt = T)
      if (!shown) DemoHome()
    }
  }
}

@Composable
private fun DemoHome() {
  var home by remember { mutableStateOf(HomeState(name = Sample.me.user.name, examples = homeExamples(Lang.ES))) }
  DemoTabs(Tab.Loro) { HomeView(state = home, onState = { home = it }, actions = HomeActions(), frozenAt = T, hour = 9) }
}

@Composable
private fun DemoTabs(which: Tab, content: @Composable () -> Unit) {
  TabScaffold(tab = which, onTab = {}, es = true, content = content)
}

/** The design system on one page: type, colour, buttons, fields, pills. */
@Composable
fun SystemSheet() {
  var text by remember { mutableStateOf("Pintura Hernández") }
  var empty by remember { mutableStateOf("") }
  Screen {
    Column(
      modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(Space.screen),
      verticalArrangement = Arrangement.spacedBy(Space.md),
    ) {
      LoroText("Display 32", TypeStyle.Display)
      LoroText("Title 26", TypeStyle.Title)
      LoroText("Heading 20", TypeStyle.Heading)
      LoroText("\$26,440.00", TypeStyle.Figure)
      LoroText("Body strong 17", TypeStyle.BodyStrong)
      LoroText("Body 17: dime el trabajo y te hago la factura.", TypeStyle.Body)
      LoroText("Support 15: todo se puede cambiar después.", TypeStyle.Support, Palette.muted)
      LoroText("Caption 13", TypeStyle.Caption, Palette.muted)
      LoroButton("Botón principal", onClick = {})
      Row(horizontalArrangement = Arrangement.spacedBy(Space.xs)) {
        LoroButton("Fuerte", onClick = {}, modifier = Modifier.weight(1f), kind = ButtonKind.Strong, size = ButtonSize.Regular)
        LoroButton("Tranquilo", onClick = {}, modifier = Modifier.weight(1f), kind = ButtonKind.Quiet, size = ButtonSize.Regular)
      }
      Row(horizontalArrangement = Arrangement.spacedBy(Space.xs)) {
        LoroButton("Compacto", onClick = {}, kind = ButtonKind.Primary, size = ButtonSize.Compact, fill = false)
        LoroButton("Borrar", onClick = {}, kind = ButtonKind.Danger, size = ButtonSize.Compact, fill = false)
        Chip("Todas", onClick = {}, on = true)
        Chip("Enviadas", onClick = {})
      }
      LoroField("Nombre de tu empresa", text, { text = it })
      LoroField("Tu email", empty, { empty = it }, placeholder = "tu@correo.com", kind = FieldKind.Email, error = "Escribe tu email.")
      Row(horizontalArrangement = Arrangement.spacedBy(Space.xs)) {
        StatusPill("Borrador")
        StatusPill("Pagada", PillTone.Good)
        StatusPill("Enviada", PillTone.Wait)
        StatusPill("Vencida", PillTone.Bad)
      }
      StepProgress(step = 3, of = 8)
    }
  }
}

/**
 * The review page opened `downDp` down: a client Loro knows (so their own address is offered for
 * the job), and with `guide` Loro's price guide already asked for under the first line.
 */
@Composable
private fun DemoReview(app: AppModel, downDp: Int, guide: Boolean) {
  val lang = Lang.ES
  val model = remember {
    val draft = CreateDraft(Sample.settings, lang).applied(Sample.parsed, null)
      .copy(customer = Sample.customer.copy(phone = com.loroai.app.data.Phone.pretty(Sample.customer.phone)), jobAddress = if (guide) Sample.clientAddress else "")
    CreateModel(app.service, Sample.settings, lang, draft = draft)
  }
  if (guide) {
    androidx.compose.runtime.LaunchedEffect(Unit) { model.draft.lines.firstOrNull()?.let { model.askLineGuide(it.id) } }
  }
  val down = with(androidx.compose.ui.platform.LocalDensity.current) { androidx.compose.ui.unit.Dp(downDp.toFloat()).roundToPx() }
  CreateFlow(model = model, start = CreateStart.Outcome(CreateOutcome.Ready("")), onSaved = {}, onClose = {}, reviewStartsAt = down)
}

/** The document sheet by itself on the page, so a picture shows it from its title down. */
@Composable
private fun DemoPaper(detail: com.loroai.app.data.DocDetail, logo: Boolean = false, end: Boolean = false) {
  val mark = remember { if (logo) demoLogo() else null }
  Screen {
    Column(
      // A start past the end settles on the end, so the picture shows the bottom of the sheet.
      modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState(initial = if (end) 1_000_000 else 0)).padding(horizontal = Space.screen, vertical = Space.sm),
    ) {
      com.loroai.app.docs.DocPaper(detail, logo = mark)
    }
  }
}

/** A stand-in for a business's own logo: a wide navy plate with its name, drawn here. */
private fun demoLogo(): androidx.compose.ui.graphics.ImageBitmap {
  val bitmap = android.graphics.Bitmap.createBitmap(360, 180, android.graphics.Bitmap.Config.ARGB_8888)
  val canvas = android.graphics.Canvas(bitmap)
  val paint = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG)
  paint.color = 0xFF1F3A5F.toInt()
  canvas.drawRoundRect(0f, 0f, 360f, 180f, 28f, 28f, paint)
  paint.color = 0xFFFFB81A.toInt()
  paint.textSize = 52f
  paint.isFakeBoldText = true
  paint.textAlign = android.graphics.Paint.Align.CENTER
  canvas.drawText("HERNÁNDEZ", 180f, 108f, paint)
  return bitmap.asImageBitmap()
}

/** A document's page over one sample document, with one of its sheets open; the clock stands still. */
@Composable
private fun DemoDocument(app: AppModel, detail: com.loroai.app.data.DocDetail, open: String = "") {
  val model = remember {
    // The page reads the document again when it opens: this stand-in answers with the same one.
    val service = object : com.loroai.app.data.LoroService by app.service {
      override suspend fun document(id: String): com.loroai.app.data.DocDetail = detail
    }
    DocumentModel(
      id = detail.doc.id, service = service, lang = Lang.ES, explain = { app.handle(it) }, detail = detail,
      showSend = open == "send", showContact = open == "contact",
    ).also { m ->
      m.clock = { java.time.ZonedDateTime.parse("2026-12-26T15:00:00Z[UTC]") }
      if (open == "schedule") m.openSchedule()
    }
  }
  DocumentView(model = model, onBack = {}, onOpen = {}, onOpenWeb = {})
}
