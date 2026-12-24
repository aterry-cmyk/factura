package com.loroai.app.onboarding

import androidx.activity.compose.BackHandler
import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.layout.Layout
import androidx.compose.foundation.text.BasicText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.loroai.app.data.Dates
import com.loroai.app.data.Lang
import com.loroai.app.data.LoroService
import com.loroai.app.data.Words
import com.loroai.app.kit.ButtonKind
import com.loroai.app.kit.ButtonSize
import com.loroai.app.kit.Card
import com.loroai.app.kit.CardTone
import com.loroai.app.kit.FieldKind
import com.loroai.app.kit.LoroButton
import com.loroai.app.kit.LoroField
import com.loroai.app.kit.LoroGlyph
import com.loroai.app.kit.LoroIcon
import com.loroai.app.kit.LoroMood
import com.loroai.app.kit.LoroText
import com.loroai.app.kit.Motion
import com.loroai.app.kit.Palette
import com.loroai.app.kit.PillTone
import com.loroai.app.kit.Pressable
import com.loroai.app.kit.Radius
import com.loroai.app.kit.Screen
import com.loroai.app.kit.Sizes
import com.loroai.app.kit.Space
import com.loroai.app.kit.StatusPill
import com.loroai.app.kit.TypeStyle
import com.loroai.app.kit.WizardBar
import com.loroai.app.kit.rememberHaptics
import kotlinx.coroutines.launch

// Making an account, one question per screen: name, birthday, business, cell, email and password,
// plan, WhatsApp. Someone who came in with a phone code skips what that already answered
// (`SignupMethod`). The language was chosen on the first screen. Nothing is saved until the end.

/**
 * `onDone` runs once the account exists and the person is signed in: the caller refreshes the app,
 * which then shows the setup. `onBack` leaves from the first question (back to the first screen).
 * `onSignIn` goes to the sign-in screen. `method` says how they came in: by email asks everything;
 * a phone proof asks less. `onWaitlist`, when given, replaces opening the waiting list on Loro's
 * site from the "invite only" screen.
 */
@Composable
fun SignupFlow(
  service: LoroService,
  lang: Lang,
  onDone: () -> Unit,
  onBack: () -> Unit,
  onSignIn: () -> Unit,
  method: SignupMethod = SignupMethod.ByEmail,
  onWaitlist: (() -> Unit)? = null,
) {
  val model = remember(service, lang, method) { SignupModel(service, lang, method) }
  SignupFlow(model, onDone, onBack, onSignIn, onWaitlist)
}

/** The same questions over a model made by the caller, so they can open at any step. */
@Composable
fun SignupFlow(model: SignupModel, onDone: () -> Unit, onBack: () -> Unit, onSignIn: () -> Unit, onWaitlist: (() -> Unit)? = null) {
  val w = model.words
  val scope = rememberCoroutineScope()
  val haptics = rememberHaptics()
  val links = LocalUriHandler.current
  var legal by remember { mutableStateOf<LegalPage?>(null) }
  val back: () -> Unit = {
    if (model.inviteOnly || !model.back()) onBack()
  }
  val finish: (Boolean) -> Unit = { whatsapp ->
    scope.launch {
      if (model.finish(whatsapp)) {
        haptics.success()
        onDone()
      } else if (!model.inviteOnly) {
        haptics.error()
      }
    }
  }
  BackHandler(enabled = !model.busy, onBack = back)
  Screen {
    if (model.inviteOnly) {
      Column(Modifier.fillMaxSize()) {
        PlainBackBar(w("Atrás", "Back"), onBack)
        BigMoment(
          mood = LoroMood.Attentive,
          title = w("Loro AI es por invitación, por ahora", "Loro AI is invite-only for now"),
          text = w("Estamos abriendo poco a poco. Únete a la lista de espera y te mandamos tu invitación.", "We're opening little by little. Join the waitlist and we'll send you an invitation."),
          style = TypeStyle.Title,
        ) {
          LoroButton(
            w("Unirme a la lista de espera", "Join the waitlist"),
            onClick = {
              if (onWaitlist != null) {
                onWaitlist()
              } else {
                try {
                  links.openUri(OnboardingLinks.WAITLIST)
                } catch (_: Exception) {
                  // No browser on this phone: nothing to open it with.
                }
              }
            },
          )
          LoroButton(w("Ya tengo cuenta", "I already have an account"), onClick = onSignIn, kind = ButtonKind.Quiet, size = ButtonSize.Regular)
        }
      }
    } else {
      Column(Modifier.fillMaxSize()) {
        WizardBar(step = model.number, of = model.total, canGoBack = !model.busy, onBack = back, backLabel = w("Atrás", "Back"))
        StepStage(model.step, { it.ordinal }, Modifier.weight(1f)) { step ->
          SignupPage(model, step, finish, onSignIn, onStartOver = onBack, onLegal = { legal = it })
        }
      }
    }
    // The terms or the privacy page, over the question; closing it comes back to the same answer.
    val page = legal
    if (page != null) LegalSheet(page, model.service, model.lang) { legal = null }
  }
}

/** One sign-up question. `onStartOver` goes back to the first screen, when the proof they came in with can't be used any more. */
@Composable
private fun SignupPage(model: SignupModel, step: SignupStep, finish: (Boolean) -> Unit, onSignIn: () -> Unit, onStartOver: () -> Unit, onLegal: (LegalPage) -> Unit) {
  val w = model.words
  val haptics = rememberHaptics()
  val next = w("Siguiente", "Next")
  val mood = model.mood(step)
  val go: () -> Unit = {
    if (model.next()) haptics.select() else if (model.errorCode != null) haptics.warning()
  }
  // The sentence for an error that isn't about one field, and the way out when the proof ran out.
  val note: @Composable () -> Unit = {
    val text = model.note
    if (step == model.step && text != null) {
      ErrorNote(text)
      if (model.mustStartOver) {
        Appear {
          LoroButton(w("Volver al inicio", "Back to the start"), onClick = onStartOver, kind = ButtonKind.Quiet, size = ButtonSize.Regular)
        }
      }
    }
  }
  when (step) {
    SignupStep.NAME ->
      QuestionStep(mood = mood, title = w("¿Cómo te llamas?", "What's your name?"), support = w("Así te saluda Loro.", "So Loro can greet you."), next = next, canContinue = model.hasAnswer, onNext = go) {
        LoroField(
          w("Tu nombre", "Your name"), model.answers.name, onValueChange = { model.answers = model.answers.copy(name = it) },
          placeholder = w("Juan Hernández", "John Smith"), kind = FieldKind.Name, error = model.errorUnder(SignupField.NAME), onSubmit = go,
        )
        note()
      }

    SignupStep.BIRTHDAY ->
      QuestionStep(
        mood = mood, title = w("¿Cuándo es tu cumpleaños?", "When's your birthday?"),
        support = w("Loro te felicita ese día. Si prefieres, sáltalo.", "Loro wishes you a happy birthday. Skip it if you'd rather."),
        next = if (model.answers.birthday == null) w("Saltar", "Skip") else next, onNext = go,
      ) {
        BirthdayFields(model)
        note()
      }

    SignupStep.COMPANY ->
      QuestionStep(mood = mood, title = w("¿Cómo se llama tu negocio?", "What's your business called?"), support = w("Sale en tus facturas.", "It goes on your invoices."), next = next, canContinue = model.hasAnswer, onNext = go) {
        LoroField(
          w("Negocio", "Business"), model.answers.company, onValueChange = { model.answers = model.answers.copy(company = it) },
          placeholder = w("Pintura Hernández LLC", "Smith Painting LLC"), error = model.errorUnder(SignupField.COMPANY), onSubmit = go,
        )
        note()
      }

    SignupStep.PHONE ->
      QuestionStep(mood = mood, title = w("Tu número de celular", "Your cell number"), support = w("Para que tus clientes y Loro te encuentren.", "So your clients and Loro can reach you."), next = next, canContinue = model.hasAnswer, onNext = go) {
        PhoneField(
          label = w("Celular", "Cell"), value = model.answers.phone, onValueChange = { model.answers = model.answers.copy(phone = it) },
          // Shape it as it's typed, never while deleting.
          reshape = { old, new -> if (new.length > old.length) Signup.phoneAsTyped(new) else new },
          placeholder = "(703) 555-0123", error = model.errorUnder(SignupField.PHONE), onSubmit = go,
        )
        note()
      }

    SignupStep.ACCOUNT ->
      QuestionStep(mood = mood, title = w("Tu email y una contraseña", "Your email and a password"), support = w("Con esto entras a Loro.", "This is how you sign in."), next = next, canContinue = model.hasAnswer, onNext = go) {
        LoroField(
          w("Tu email", "Your email"), model.answers.email, onValueChange = { model.answers = model.answers.copy(email = it) },
          placeholder = w("tu@correo.com", "you@email.com"), kind = FieldKind.Email, error = model.errorUnder(SignupField.EMAIL),
        )
        if (model.emailTaken) {
          Appear {
            LoroButton(w("Entrar", "Sign in"), onClick = onSignIn, kind = ButtonKind.Quiet, size = ButtonSize.Regular)
          }
        }
        Column(verticalArrangement = Arrangement.spacedBy(Space.xs)) {
          val passwordError = model.errorUnder(SignupField.PASSWORD)
          LoroField(
            w("Contraseña", "Password"), model.answers.password, onValueChange = { model.answers = model.answers.copy(password = it) },
            kind = FieldKind.NewPassword, error = passwordError, onSubmit = go,
          )
          if (passwordError == null) {
            LoroText(w("Mínimo 8 caracteres, con letras y números.", "At least 8 characters, with letters and numbers."), TypeStyle.Caption, Palette.muted)
          }
        }
        note()
      }

    SignupStep.PLAN ->
      QuestionStep(
        mood = mood, title = w("Escoge tu plan", "Choose your plan"),
        support = w("Los dos empiezan con ${PlanOption.TRIAL_DAYS} días gratis.", "Both start with ${PlanOption.TRIAL_DAYS} days free."),
        next = next, onNext = go,
      ) {
        note()
        Column(verticalArrangement = Arrangement.spacedBy(Space.xs)) {
          for (plan in PlanOption.all) {
            PlanCard(plan, model.lang, on = model.answers.plan == plan.id) { model.answers = model.answers.copy(plan = plan.id) }
          }
          val planError = model.errorUnder(SignupField.PLAN)
          if (planError != null) IssueLine(planError)
          LoroText(PlanOption.trialNote(model.lang), TypeStyle.Caption, Palette.muted, modifier = Modifier.padding(horizontal = Space.xxs))
        }
      }

    SignupStep.WHATSAPP ->
      QuestionStep(
        mood = mood, title = w("¿Loro por WhatsApp?", "Loro on WhatsApp?"),
        next = if (model.busy) w("Creando tu cuenta…", "Creating your account…") else w("Sí, quiero Loro en WhatsApp", "Yes, I want Loro on WhatsApp"),
        busy = model.busy, onNext = { finish(true) },
        secondary = {
          LoroButton(w("Ahora no", "Not now"), onClick = { finish(false) }, kind = ButtonKind.Quiet, size = ButtonSize.Regular, enabled = !model.busy)
        },
      ) {
        note()
        Card(tone = CardTone.Soft) {
          Column(verticalArrangement = Arrangement.spacedBy(Space.sm)) {
            WhatsAppLine(LoroIcon.Mic, w("Mándale una nota de voz a Loro y te devuelve la factura lista.", "Send Loro a voice note and get the invoice back, ready."))
            WhatsAppLine(LoroIcon.Lock, w("Nada le llega a tu cliente sin que digas «Enviar».", "Nothing reaches your client until you say \"Send\"."))
            WhatsAppLine(LoroIcon.Settings, w("Lo conectas después en Ajustes.", "You connect it afterwards in Settings."))
          }
        }
        // Either button creates the account: what he accepts by doing it, with both pages a tap away.
        LegalLine(w, onOpen = onLegal)
      }
  }
}

/** One of the three sentences about Loro on WhatsApp. */
@Composable
private fun WhatsAppLine(icon: ImageVector, text: String) {
  Row(horizontalArrangement = Arrangement.spacedBy(Space.sm)) {
    LoroGlyph(icon, tint = Palette.green, size = Sizes.icon, modifier = Modifier.padding(top = 2.dp))
    LoroText(text, TypeStyle.Body, modifier = Modifier.weight(1f))
  }
}

/**
 * The birthday: three small fields (day, month and year, in the order each language says a date),
 * with the chosen day said in words above them. Empty fields mean "skipped"; anything typed is
 * checked when Next is pressed.
 */
@Composable
private fun BirthdayFields(model: SignupModel) {
  val w = model.words
  val saved = remember { (model.answers.birthday ?: "").split("-") }
  var year by remember { mutableStateOf(if (saved.size == 3) saved[0].trimStart('0') else "") }
  var month by remember { mutableStateOf(if (saved.size == 3) saved[1].trimStart('0') else "") }
  var day by remember { mutableStateOf(if (saved.size == 3) saved[2].trimStart('0') else "") }
  // What the three fields add up to: nothing when all are empty, otherwise the day as typed
  // (a day that doesn't exist is caught by Next, in words).
  val store: (String, String, String) -> Unit = { y, m, d ->
    val typed = if (y.isEmpty() && m.isEmpty() && d.isEmpty()) {
      null
    } else {
      y.padStart(4, '0') + "-" + m.padStart(2, '0') + "-" + d.padStart(2, '0')
    }
    model.answers = model.answers.copy(birthday = typed)
  }
  val chosen = model.answers.birthday?.let { Dates.day(it) }
  val error = model.errorUnder(SignupField.BIRTHDAY)
  Column(verticalArrangement = Arrangement.spacedBy(Space.xs)) {
    Card {
      Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Space.sm)) {
        LoroText(
          if (chosen != null) Dates.long(chosen.toString(), model.lang) else w("Escribe el día, el mes y el año", "Type the day, the month and the year"),
          TypeStyle.Heading, if (chosen != null) Palette.ink else Palette.muted,
          modifier = Modifier.fillMaxWidth(), align = TextAlign.Center,
        )
        Row(horizontalArrangement = Arrangement.spacedBy(Space.xs)) {
          // "15 de junio" in Spanish, "June 15" in English.
          if (model.lang == Lang.ES) {
            DigitsField(w("Día", "Day"), day, "15", 2, 1f) {
              day = it
              store(year, month, it)
            }
            DigitsField(w("Mes", "Month"), month, "6", 2, 1f) {
              month = it
              store(year, it, day)
            }
          } else {
            DigitsField(w("Mes", "Month"), month, "6", 2, 1f) {
              month = it
              store(year, it, day)
            }
            DigitsField(w("Día", "Day"), day, "15", 2, 1f) {
              day = it
              store(year, month, it)
            }
          }
          DigitsField(w("Año", "Year"), year, "1990", 4, 1.4f) {
            year = it
            store(it, month, day)
          }
        }
      }
    }
    if (error != null) IssueLine(error)
    if (model.answers.birthday != null) {
      LoroButton(
        w("Quitar la fecha", "Clear the date"),
        onClick = {
          day = ""
          month = ""
          year = ""
          model.answers = model.answers.copy(birthday = null)
        },
        kind = ButtonKind.Quiet, size = ButtonSize.Compact, fill = false,
      )
    }
  }
}

/** A short field that takes digits only: a day, a month, a year. `share` is its part of the row's width. */
@Composable
private fun RowScope.DigitsField(label: String, value: String, placeholder: String, digits: Int, share: Float, onChange: (String) -> Unit) {
  LoroField(
    label, value,
    onValueChange = { text -> onChange(text.filter { c -> c in '0'..'9' }.take(digits)) },
    modifier = Modifier.weight(share), placeholder = placeholder, kind = FieldKind.Number,
  )
}

/** A plan to choose: its name, the 14 free days and the price after them, and what it gives. */
@Composable
private fun PlanCard(plan: PlanOption, lang: Lang, on: Boolean, onClick: () -> Unit) {
  val w = Words(lang)
  val haptics = rememberHaptics()
  val shape = RoundedCornerShape(Radius.lg)
  val fill by animateColorAsState(if (on) Palette.sunSoft else Palette.surface, Motion.quick(), label = "plan")
  Pressable(
    onClick = {
      haptics.select()
      onClick()
    },
    amount = 0.98f, tapFeel = false,
    modifier = Modifier.fillMaxWidth().semantics(mergeDescendants = true) { selected = on },
  ) {
    Column(
      modifier = Modifier
        .fillMaxWidth()
        .background(fill, shape)
        .border(if (on) 2.dp else 1.dp, if (on) Palette.sun else Palette.line, shape)
        .padding(horizontal = Space.md, vertical = Space.sm),
      verticalArrangement = Arrangement.spacedBy(Space.xxs),
    ) {
      Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(Space.xs)) {
        LoroGlyph(if (on) LoroIcon.CheckCircle else LoroIcon.Circle, tint = if (on) Palette.green else Palette.line, size = 24.dp)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(Space.xxs)) {
          // The name and "Más popular" side by side; the pill drops under the name when narrow.
          PlanHead(plan.name(lang), if (plan.popular) w("Más popular", "Most popular") else null)
          // Free today comes first and in green; the price after it is said just as plainly.
          val green = Palette.green
          BasicText(
            text = buildAnnotatedString {
              withStyle(SpanStyle(color = green, fontWeight = FontWeight.Bold)) { append(PlanOption.trialWords(lang)) }
              append(plan.afterTrial(lang))
            },
            style = TypeStyle.Support.textStyle.copy(color = Palette.ink),
          )
        }
      }
      Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        for (perk in plan.perks(lang)) {
          Row(horizontalArrangement = Arrangement.spacedBy(Space.xs)) {
            LoroGlyph(LoroIcon.Check, tint = Palette.green, size = 14.dp, modifier = Modifier.padding(top = 3.dp))
            LoroText(perk, TypeStyle.Support, Palette.muted, modifier = Modifier.weight(1f))
          }
        }
      }
    }
  }
}

/** A plan's name with its pill beside it, or under it when the two don't fit on one line. */
@Composable
private fun PlanHead(name: String, pill: String?) {
  Layout(
    content = {
      LoroText(name, TypeStyle.BodyStrong, maxLines = 1, shrink = true)
      if (pill != null) StatusPill(pill, PillTone.Good)
    },
    modifier = Modifier.fillMaxWidth(),
  ) { measurables, constraints ->
    val loose = constraints.copy(minWidth = 0, minHeight = 0)
    val gap = Space.xs.roundToPx()
    val drop = Space.xxs.roundToPx()
    val first = measurables[0].measure(loose)
    val second = measurables.getOrNull(1)?.measure(loose)
    val side = second == null || first.width + gap + second.width <= constraints.maxWidth
    val height = if (second == null) first.height else if (side) maxOf(first.height, second.height) else first.height + drop + second.height
    layout(constraints.maxWidth, height) {
      if (second == null) {
        first.placeRelative(0, 0)
      } else if (side) {
        first.placeRelative(0, (height - first.height) / 2)
        second.placeRelative(first.width + gap, (height - second.height) / 2)
      } else {
        first.placeRelative(0, 0)
        second.placeRelative(0, first.height + drop)
      }
    }
  }
}
