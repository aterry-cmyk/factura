package com.loroai.app.onboarding

import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.dp
import com.loroai.app.data.AppModel
import com.loroai.app.data.Lang
import com.loroai.app.data.Settings
import com.loroai.app.kit.ButtonKind
import com.loroai.app.kit.ButtonSize
import com.loroai.app.kit.Card
import com.loroai.app.kit.CardTone
import com.loroai.app.kit.Chip
import com.loroai.app.kit.ChoiceRow
import com.loroai.app.kit.FieldKind
import com.loroai.app.kit.LoroButton
import com.loroai.app.kit.LoroField
import com.loroai.app.kit.LoroGlyph
import com.loroai.app.kit.LoroIcon
import com.loroai.app.kit.LoroText
import com.loroai.app.kit.Palette
import com.loroai.app.kit.PillTone
import com.loroai.app.kit.Radius
import com.loroai.app.kit.Screen
import com.loroai.app.kit.Sizes
import com.loroai.app.kit.Space
import com.loroai.app.kit.StatusPill
import com.loroai.app.kit.TypeStyle
import com.loroai.app.kit.WizardBar
import com.loroai.app.kit.rememberHaptics
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

// The business questions after the first sign-in (the web's /welcome): who you are, how customers
// reach you, where you work, how you get paid, how Loro talks, your logo. Steps 1–6 are saved
// together at the end of step 6; then his prices (the app's own step, skippable, not one of the
// seven); the logo is its own upload; then the Loro team's help when it applies, and "all set".

/**
 * From the app's shared state: starts with what the account already has, keeps the app's language
 * in step, and lets the app notice an ended session. `onDone` runs when the person taps "Hacer mi
 * primera factura": the caller refreshes the app (`app.refresh()`), which now finds the account
 * set up.
 */
@Composable
fun SetupFlow(app: AppModel, onDone: () -> Unit) {
  val model = remember(app) {
    val made = SetupModel(
      service = app.service,
      settings = app.me?.settings ?: Settings(lang = app.lang, onboarded = false),
      ownerName = app.me?.user?.name ?: "",
      lang = app.lang,
    )
    made.onError = { error -> app.handle(error) }
    made
  }
  SetupScreen(model, onLang = { app.lang = it }, onDone = onDone)
}

/** The same questions over a model made by the caller, so a demo can open any step. */
@Composable
fun SetupFlow(model: SetupModel, onDone: () -> Unit) {
  SetupScreen(model, onLang = {}, onDone = onDone)
}

/** The list a question opens over the page. */
private enum class SetupSheet { STATE, COUNTRY }

/** `onLang` runs when the language is changed inside the questions. */
@Composable
private fun SetupScreen(model: SetupModel, onLang: (Lang) -> Unit, onDone: () -> Unit) {
  val w = model.words
  val lang = model.lang
  val haptics = rememberHaptics()
  var sheet by remember { mutableStateOf<SetupSheet?>(null) }
  val locked = model.busy || model.logoBusy || model.prices.saving
  LaunchedEffect(lang) { onLang(lang) }
  // The phone's own back does what the arrow does. The hello and "all set" have nothing before them.
  BackHandler(enabled = sheet == null && Setup.previous(model.step) != null) { model.back() }
  Screen {
    Column(Modifier.fillMaxSize()) {
      if (model.step != SetupStep.HELLO && model.step != SetupStep.DONE) {
        WizardBar(
          step = model.number, of = SetupStep.COUNTED, canGoBack = !locked, onBack = { model.back() },
          backLabel = w("Atrás", "Back"),
          trailingTitle = if (model.step == SetupStep.PRICES) w("Saltar", "Skip") else null,
          onTrailing = {
            haptics.select()
            model.skipPrices()
          },
        )
      }
      StepStage(model.step, { it.ordinal }, Modifier.weight(1f)) { step ->
        SetupPage(model, step, onDone, openSheet = { sheet = it })
      }
    }
    when (sheet) {
      SetupSheet.STATE -> {
        BackHandler { sheet = null }
        OptionSheet(
          title = w("¿En qué estado trabajas?", "Which state do you work in?"), options = Places.states, chosen = model.answers.state, lang = lang,
          pick = {
            model.answers = model.answers.copy(state = it.code)
            sheet = null
          },
          close = { sheet = null }, searchable = true,
        )
      }
      SetupSheet.COUNTRY -> {
        BackHandler { sheet = null }
        OptionSheet(
          title = w("País", "Country"), options = Places.countries, chosen = model.answers.country, lang = lang,
          pick = {
            model.answers = model.answers.copy(country = it.code)
            sheet = null
          },
          close = { sheet = null },
        )
      }
      null -> {}
    }
  }
}

/** One setup screen. */
@Composable
private fun SetupPage(model: SetupModel, step: SetupStep, onDone: () -> Unit, openSheet: (SetupSheet) -> Unit) {
  val w = model.words
  val lang = model.lang
  val a = model.answers
  val next = w("Siguiente", "Next")
  val mood = model.mood(step)
  val scope = rememberCoroutineScope()
  val haptics = rememberHaptics()
  val focusManager = LocalFocusManager.current
  val scroll = rememberScrollState()
  val anchors = remember { Anchors() }
  val margin = with(LocalDensity.current) { Space.xxxl.roundToPx() }
  // Next: move on, and when something is missing, bring the first missing thing into view.
  val go: () -> Unit = {
    scope.launch {
      if (model.step == step) {
        model.next()
        val missing = model.issues(step)
        if (model.serverErrors.isNotEmpty() || model.prices.saveError != null) {
          haptics.error()
        } else if (model.step != step) {
          if (model.step == SetupStep.DONE) haptics.success() else haptics.select()
        } else if (missing.isNotEmpty()) {
          haptics.warning()
          val first = missing.first()
          val key: SetupIssue = when (first) {
            SetupIssue.Website -> SetupIssue.Site
            SetupIssue.PayLink -> SetupIssue.PayDetail(PayKind.CARD)
            else -> first
          }
          anchors.reveal(key, scroll, margin)
        }
      }
    }
  }
  // What the server refused, at the top of the step it sent the person back to.
  val errors: @Composable () -> Unit = {
    if (step == model.step && model.serverErrors.isNotEmpty()) ErrorNote(model.serverErrors)
  }
  when (step) {
    SetupStep.HELLO ->
      BigMoment(
        mood = mood,
        title = if (a.firstName.isEmpty()) w("¡Hola! Soy Loro.", "Hi! I'm Loro.") else w("¡Hola, ${a.firstName}! Soy Loro.", "Hi, ${a.firstName}! I'm Loro."),
        text = w("Te hago unas preguntas rápidas para que tus facturas salgan con tus datos. Son unos 2 minutos, y todo se puede cambiar después en Ajustes.", "A few quick questions so your invoices go out with your details. About 2 minutes, and you can change everything later in Settings."),
        extra = { LanguageChips(model) },
      ) {
        LoroButton(w("Empezar", "Let's go"), onClick = go)
      }

    SetupStep.BUSINESS ->
      QuestionStep(
        mood = mood, title = w("¿Cómo se llama tu negocio?", "What's your business called?"), support = w("Así sale arriba en tus facturas.", "That's what goes at the top of your invoices."),
        next = next, canContinue = model.hasAnswer, onNext = go, scroll = scroll, anchors = anchors,
      ) {
        errors()
        LoroField(
          w("Nombre del negocio", "Business name"), a.name, onValueChange = { model.answers = model.answers.copy(name = it) },
          modifier = Modifier.anchor(anchors, SetupIssue.Name), placeholder = w("Pintura Hernández", "Smith Painting"), error = model.message(SetupIssue.Name, step),
        )
        LoroField(w("Tu nombre", "Your name"), a.owner, onValueChange = { model.answers = model.answers.copy(owner = it) }, kind = FieldKind.Name)
        Column(verticalArrangement = Arrangement.spacedBy(Space.xs)) {
          AsideHeading(w("¿A qué te dedicas?", "What kind of work do you do?"), hint = w("Escoge todos los que hagas. Así sé cómo escribir tus trabajos.", "Pick all that apply. So I know how to write up your jobs."))
          val picked = Trade.list(a.trade)
          Flow {
            for (trade in Trade.all) {
              Chip(trade.name(lang), onClick = { model.answers = model.answers.copy(trade = Trade.toggled(trade.id, model.answers.trade)) }, on = picked.contains(trade.id))
            }
          }
        }
      }

    SetupStep.REGISTERED ->
      QuestionStep(
        mood = mood, title = w("¿Tu negocio está registrado?", "Is your business registered?"), support = w("Si no, no pasa nada: puedes hacer facturas igual.", "If not, that's fine: you can still make invoices."),
        next = next, onNext = go, scroll = scroll, anchors = anchors,
      ) {
        errors()
        Column(Modifier.anchor(anchors, SetupIssue.Registration), verticalArrangement = Arrangement.spacedBy(Space.xs)) {
          for (kind in SetupChoices.legalEntities) {
            ChoiceRow(SetupChoices.legalLabel(kind, lang), on = a.legalEntity == kind, onClick = { model.answers = model.answers.copy(legalEntity = kind) })
          }
          Issue(model, SetupIssue.Registration, step)
        }
        Column(Modifier.anchor(anchors, SetupIssue.Ein), verticalArrangement = Arrangement.spacedBy(Space.xs)) {
          AsideHeading(w("¿Tienes número EIN del IRS?", "Do you have an EIN from the IRS?"), hint = w("Es el número de tu negocio para impuestos (como un Social Security del negocio).", "Your business's tax number (like a Social Security number for the business)."))
          PairChoice(first = w("Sí", "Yes"), second = w("No", "No"), chosen = yesNo(a.hasEin), pick = { model.answers = model.answers.copy(hasEin = it == 0) })
          Issue(model, SetupIssue.Ein, step)
        }
        Column(Modifier.anchor(anchors, SetupIssue.Site), verticalArrangement = Arrangement.spacedBy(Space.xs)) {
          AsideHeading(w("¿Tienes página web?", "Do you have a website?"))
          PairChoice(first = w("Sí", "Yes"), second = w("No", "No"), chosen = yesNo(a.hasSite), pick = { model.answers = model.answers.copy(hasSite = it == 0) })
          Issue(model, SetupIssue.Site, step)
          if (a.hasSite == true) {
            Appear {
              WebField(
                w("Tu página web", "Your website"), a.website, onValueChange = { model.answers = model.answers.copy(website = it) },
                placeholder = w("www.minegocio.com", "www.mybusiness.com"), error = model.message(SetupIssue.Website, step),
              )
            }
          }
        }
      }

    SetupStep.CONTACT ->
      QuestionStep(
        mood = mood, title = w("¿Cómo te contactan tus clientes?", "How do customers reach you?"), support = w("Esto sale en tus facturas. Solo el teléfono y el email son importantes.", "This goes on your invoices. Phone and email matter most."),
        next = next, onNext = go, scroll = scroll, anchors = anchors,
      ) {
        errors()
        PhoneField(
          label = w("Teléfono", "Phone"), value = a.phone, onValueChange = { model.answers = model.answers.copy(phone = it) },
          reshape = { old, new -> if (new.length > old.length) Signup.phoneAsTyped(new) else new },
          modifier = Modifier.anchor(anchors, SetupIssue.PhoneNumber), placeholder = "(301) 555-0199", error = model.message(SetupIssue.PhoneNumber, step),
        )
        LoroField(
          w("Email", "Email"), a.email, onValueChange = { model.answers = model.answers.copy(email = it) },
          modifier = Modifier.anchor(anchors, SetupIssue.EmailAddress), placeholder = w("tu@correo.com", "you@email.com"), kind = FieldKind.Email, error = model.message(SetupIssue.EmailAddress, step),
        )
        LoroField(w("Dirección (opcional)", "Address (optional)"), a.address, onValueChange = { model.answers = model.answers.copy(address = it) })
      }

    SetupStep.PLACE ->
      QuestionStep(mood = mood, title = w("¿En qué estado trabajas?", "Which state do you work in?"), next = next, onNext = go, scroll = scroll, anchors = anchors) {
        errors()
        SelectRow(
          label = w("Estado", "State"), value = Places.state(a.state)?.name(lang), placeholder = w("Escoge tu estado", "Pick your state"), error = model.message(SetupIssue.State, step),
          onClick = {
            focusManager.clearFocus()
            openSheet(SetupSheet.STATE)
          },
          modifier = Modifier.anchor(anchors, SetupIssue.State),
        )
        Column(Modifier.anchor(anchors, SetupIssue.TaxRate), verticalArrangement = Arrangement.spacedBy(Space.xs)) {
          AsideHeading(w("¿Cobras impuesto sobre la venta?", "Do you charge sales tax?"), hint = w("Muchos contratistas no lo cobran en la mano de obra. Si no sabes, pon «No»; lo puedes cambiar en cada factura.", "Many contractors don't charge it on labor. If you're not sure, pick “No”; you can change it on each invoice."))
          PairChoice(first = w("No", "No"), second = w("Sí", "Yes"), chosen = if (a.chargesTax) 1 else 0, pick = { model.answers = model.answers.copy(chargesTax = it == 1) })
          if (a.chargesTax) {
            Appear {
              LoroField(
                w("Porcentaje de impuesto (%)", "Tax percent (%)"), a.taxRate, onValueChange = { model.answers = model.answers.copy(taxRate = Setup.cleanRate(it)) },
                placeholder = "6", kind = FieldKind.Number, error = model.message(SetupIssue.TaxRate, step),
              )
            }
          }
        }
      }

    SetupStep.PAYMENT ->
      QuestionStep(
        mood = mood, title = w("¿Cómo te pagan?", "How do you get paid?"), support = w("Escoge todas las que uses. Salen en la factura para que tu cliente sepa cómo pagarte.", "Pick every one you use. They show on the invoice so your customer knows how to pay."),
        next = next, onNext = go, scroll = scroll, anchors = anchors,
      ) {
        errors()
        Column(Modifier.anchor(anchors, SetupIssue.PayNone), verticalArrangement = Arrangement.spacedBy(Space.xs)) {
          for (kind in PayKind.entries) {
            PayRow(model, kind, step, Modifier.anchor(anchors, SetupIssue.PayDetail(kind)))
          }
          Issue(model, SetupIssue.PayNone, step)
        }
        Column(verticalArrangement = Arrangement.spacedBy(Space.xxs)) {
          AsideHeading(w("¿Cuándo vence la factura?", "When is the invoice due?"))
          Flow {
            for (n in SetupChoices.due) {
              Chip(SetupChoices.dueLabel(n, lang), onClick = { model.answers = model.answers.copy(dueDays = n) }, on = a.dueDays == n)
            }
          }
        }
        Column(verticalArrangement = Arrangement.spacedBy(Space.xxs)) {
          AsideHeading(w("Si no te pagan, ¿cada cuánto le recuerdo?", "If they don't pay, how often should I remind them?"))
          Flow {
            for (n in SetupChoices.reminder) {
              Chip(SetupChoices.reminderLabel(n, lang), onClick = { model.answers = model.answers.copy(reminderDays = n) }, on = a.reminderDays == n)
            }
          }
        }
      }

    SetupStep.VOICE ->
      QuestionStep(
        mood = mood, title = w("¿Cómo quieres que te hable?", "How should I talk to you?"), support = w("Escoge tu país y te hablo con su acento.", "Pick your country and I'll talk with its accent."),
        next = if (model.busy) w("Guardando…", "Saving…") else w("Guardar", "Save"), busy = model.busy, onNext = go, scroll = scroll, anchors = anchors,
      ) {
        errors()
        SelectRow(
          label = w("País", "Country"), value = Places.country(a.country)?.name(lang), placeholder = w("País", "Country"), error = null,
          onClick = {
            focusManager.clearFocus()
            openSheet(SetupSheet.COUNTRY)
          },
        )
        Column(verticalArrangement = Arrangement.spacedBy(Space.xs)) {
          ChoiceRow(w("Voz de mujer", "Woman's voice"), on = a.voiceGender == "female", onClick = { model.answers = model.answers.copy(voiceGender = "female") })
          ChoiceRow(w("Voz de hombre", "Man's voice"), on = a.voiceGender == "male", onClick = { model.answers = model.answers.copy(voiceGender = "male") })
        }
        Column(verticalArrangement = Arrangement.spacedBy(Space.xxs)) {
          AsideHeading(w("Idioma de la app", "App language"))
          LanguageChips(model)
        }
      }

    SetupStep.PRICES -> {
      // The common jobs are asked for the first time the step shows.
      LaunchedEffect(Unit) { model.prices.loadStarters() }
      QuestionStep(
        mood = mood, title = w("¿Cuánto cobras?", "What do you charge?"),
        support = w("Pon tus precios y Loro los usa cuando no digas uno. Lo puedes saltar.", "Add your prices and Loro uses them when you don't say one. You can skip this."),
        next = if (model.prices.saving) w("Guardando…", "Saving…") else next, busy = model.prices.saving, onNext = go, scroll = scroll,
      ) {
        SetupPricesStep(model.prices, lang)
      }
    }

    SetupStep.LOGO -> LogoStep(model, next, go, scroll)

    SetupStep.HELP ->
      QuestionStep(
        mood = mood, title = w("Te podemos ayudar", "We can help"), support = w("Muchos contratistas empiezan así. Si quieres, el equipo de Loro te ayuda:", "Lots of contractors start out like this. If you want, the Loro team can help:"),
        next = w("Seguir", "Continue"), onNext = go, scroll = scroll,
      ) {
        if (model.offers.website) {
          HelpOffer(
            model, wants = "website",
            title = w("Tu página web profesional", "Your professional website"),
            text = w("Lista para tus clientes, con tus trabajos, tus servicios y tu teléfono.", "Ready for your customers, with your work, your services and your phone."),
            price = "\$300",
          )
        }
        if (model.offers.ein) {
          HelpOffer(
            model, wants = "ein",
            title = w("Registrar tu negocio y sacar tu EIN", "Register your business and get your EIN"),
            text = (if (a.legalEntity == "none") w("Te ayudamos a registrar tu LLC y sacar tu EIN.", "We help you register your LLC and get your EIN.") else w("Te ayudamos a sacar el EIN de tu negocio.", "We help you get your business's EIN.")) +
              " " + w("El IRS da el EIN gratis; nosotros hacemos el trámite por ti.", "The IRS gives EINs for free; we do the paperwork for you."),
            price = w("Te llamamos con el precio", "We'll call you with the price"),
          )
        }
      }

    SetupStep.DONE ->
      BigMoment(
        mood = mood,
        title = w("¡Listo! Ya estoy anotado.", "All set! Got it all down."),
        text = w("Ahora dime tu primera factura. Por ejemplo: «Factura para Juan, pintar la cocina, 2,200».", "Now tell me your first invoice. For example: “Invoice for Juan, paint the kitchen, 2,200”."),
      ) {
        LoroButton(w("Hacer mi primera factura", "Make my first invoice"), onClick = onDone)
      }
  }
}

/** Yes is the first of a pair, no the second; null while nothing is chosen. */
private fun yesNo(answer: Boolean?): Int? = if (answer == null) null else if (answer) 0 else 1

/** Español / English: it changes the questions as they stand, and the app after them. */
@Composable
private fun LanguageChips(model: SetupModel) {
  Row(horizontalArrangement = Arrangement.spacedBy(Space.xs)) {
    for (l in Lang.entries) {
      Chip(if (l == Lang.ES) "Español" else "English", onClick = { model.answers = model.answers.copy(lang = l) }, on = model.answers.lang == l)
    }
  }
}

/** The line under a group of choices, once Next was tried and that choice is still missing. */
@Composable
private fun Issue(model: SetupModel, issue: SetupIssue, step: SetupStep) {
  val text = model.message(issue, step)
  if (text != null) IssueLine(text)
}

/** The icon beside a way to get paid. */
private fun payIcon(kind: PayKind): ImageVector = when (kind) {
  PayKind.CHECK -> LoroIcon.Edit
  PayKind.ZELLE -> LoroIcon.Send
  PayKind.VENMO -> LoroIcon.Person
  PayKind.CASH -> LoroIcon.Money
  PayKind.BANK -> LoroIcon.Bank
  PayKind.CARD -> LoroIcon.Card
  PayKind.OTHER -> LoroIcon.Chat
}

/** A way to get paid: tap to switch it on, and its detail opens under it. */
@Composable
private fun PayRow(model: SetupModel, kind: PayKind, step: SetupStep, modifier: Modifier = Modifier) {
  val lang = model.lang
  val on = model.answers.isOn(kind)
  val label = kind.detailLabel(lang)
  Column(modifier, verticalArrangement = Arrangement.spacedBy(Space.xs)) {
    ChoiceRow(
      kind.title(lang), on = on, onClick = { model.toggle(kind) },
      leading = { LoroGlyph(payIcon(kind), tint = if (on) Palette.ink else Palette.muted) },
    )
    if (on && label != null) {
      Appear(Modifier.padding(start = Space.md, bottom = Space.xs)) {
        val error = model.message(SetupIssue.PayDetail(kind), step) ?: if (kind == PayKind.CARD) model.message(SetupIssue.PayLink, step) else null
        if (kind == PayKind.CARD) {
          WebField(label, model.answers.detail(kind), onValueChange = { model.answers = model.answers.withDetail(kind, it) }, placeholder = "https://", error = error)
        } else {
          LoroField(label, model.answers.detail(kind), onValueChange = { model.answers = model.answers.withDetail(kind, it) }, error = error)
        }
      }
    }
  }
}

/** The logo question: pick a picture from the phone, see it, or skip. */
@Composable
private fun LogoStep(model: SetupModel, next: String, go: () -> Unit, scroll: ScrollState) {
  val w = model.words
  val scope = rememberCoroutineScope()
  val haptics = rememberHaptics()
  val context = LocalContext.current
  val picker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri: Uri? ->
    if (uri != null) {
      scope.launch {
        val bytes = withContext(Dispatchers.IO) {
          try {
            context.contentResolver.openInputStream(uri)?.use { it.readBytes() }
          } catch (_: Exception) {
            null
          }
        }
        if (bytes == null) {
          // The picture couldn't be read from the phone at all.
          model.logoUnreadable()
          haptics.warning()
        } else {
          // A big photo is made smaller first, off the main thread.
          val file = withContext(Dispatchers.Default) { LogoImage.prepare(bytes) }
          model.uploadLogo(file)
          if (model.logoError == null) haptics.success() else haptics.error()
        }
      }
    }
  }
  val pickTitle = if (model.logoBusy) w("Subiendo…", "Uploading…") else if (model.hasLogo) w("Cambiar logo", "Change logo") else w("Subir mi logo", "Upload my logo")
  QuestionStep(
    mood = model.mood(SetupStep.LOGO), title = w("¿Tienes un logo?", "Do you have a logo?"),
    support = w("Sale arriba en tus facturas. PNG o JPG, hasta 1 MB. Si no tienes, no pasa nada.", "It goes at the top of your invoices. PNG or JPG, up to 1 MB. No logo is fine too."),
    next = if (model.hasLogo) next else w("Saltar", "Skip"), canContinue = !model.logoBusy, onNext = go, scroll = scroll,
  ) {
    val error = model.logoError
    if (error != null) ErrorNote(error)
    Card(tone = CardTone.Soft) {
      Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(Space.md)) {
        LogoPreview(model.logo, saved = model.hadLogo)
        LoroButton(
          pickTitle,
          onClick = {
            try {
              picker.launch("image/*")
            } catch (_: Exception) {
              // No app on this phone can pick a picture.
              model.logoUnreadable()
            }
          },
          kind = ButtonKind.Strong, size = ButtonSize.Regular, busy = model.logoBusy,
        )
      }
    }
  }
}

/**
 * The logo as it will look on an invoice, or the place where it will go. `saved`: the account
 * already has one (it can't be fetched here, so it's shown as a tick).
 */
@Composable
private fun LogoPreview(data: ByteArray?, saved: Boolean) {
  val shape = RoundedCornerShape(Radius.md)
  val picture = remember(data) { data?.let { LogoImage.preview(it) }?.asImageBitmap() }
  val line = Palette.line
  Box(
    modifier = Modifier.widthIn(max = 220.dp).fillMaxWidth().height(132.dp).background(Palette.surface, shape).clearAndSetSemantics {},
    contentAlignment = Alignment.Center,
  ) {
    if (picture != null) {
      Image(bitmap = picture, contentDescription = null, modifier = Modifier.fillMaxSize().padding(Space.sm), contentScale = ContentScale.Fit)
    } else {
      // A dashed outline: something goes here.
      Box(
        Modifier.matchParentSize().drawBehind {
          val stroke = 2.dp.toPx()
          val dash = 6.dp.toPx()
          val corner = Radius.md.toPx()
          drawRoundRect(
            color = line,
            topLeft = Offset(stroke / 2, stroke / 2),
            size = Size(size.width - stroke, size.height - stroke),
            cornerRadius = CornerRadius(corner, corner),
            style = Stroke(width = stroke, pathEffect = PathEffect.dashPathEffect(floatArrayOf(dash, dash), 0f)),
          )
        },
      )
      LoroGlyph(if (saved) LoroIcon.CheckCircle else LoroIcon.Image, tint = if (saved) Palette.green else Palette.muted, size = 34.dp)
    }
  }
}

/** One thing the Loro team can do: what it is, what it costs, and "yes, I'm interested". */
@Composable
private fun HelpOffer(model: SetupModel, wants: String, title: String, text: String, price: String) {
  val w = model.words
  val scope = rememberCoroutineScope()
  val haptics = rememberHaptics()
  val state = model.asked[wants]
  // The soft card, so the forest button on it reads in dark mode too.
  Card(tone = CardTone.Soft) {
    Column(verticalArrangement = Arrangement.spacedBy(Space.sm)) {
      Column(verticalArrangement = Arrangement.spacedBy(Space.xxs)) {
        LoroText(title, TypeStyle.BodyStrong)
        LoroText(text, TypeStyle.Support, Palette.muted)
      }
      StatusPill(price, PillTone.Wait)
      if (state == SetupModel.Asked.SENT) {
        Appear {
          Row(Modifier.heightIn(min = Sizes.tap), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.xs)) {
            LoroGlyph(LoroIcon.CheckCircle, tint = Palette.green)
            LoroText(w("Listo, te llamamos pronto", "Done, we'll call you soon"), TypeStyle.BodyStrong, Palette.green)
          }
        }
      } else {
        LoroButton(
          w("Sí, me interesa", "Yes, I'm interested"),
          onClick = {
            scope.launch {
              model.askHelp(wants)
              if (model.asked[wants] == SetupModel.Asked.SENT) haptics.success() else haptics.error()
            }
          },
          kind = ButtonKind.Strong, size = ButtonSize.Regular, busy = state == SetupModel.Asked.BUSY,
        )
        if (state == SetupModel.Asked.FAILED) IssueLine(w("No se pudo enviar. Intenta otra vez.", "Couldn't send it. Try again."))
      }
    }
  }
}
