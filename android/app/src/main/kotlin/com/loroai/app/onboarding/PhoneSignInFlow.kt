package com.loroai.app.onboarding

import androidx.activity.compose.BackHandler
import androidx.compose.animation.core.Animatable
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.loroai.app.data.Lang
import com.loroai.app.data.LoroService
import com.loroai.app.data.PhoneVerify
import com.loroai.app.kit.ButtonKind
import com.loroai.app.kit.ButtonSize
import com.loroai.app.kit.LocalCompact
import com.loroai.app.kit.LocalReduceMotion
import com.loroai.app.kit.LoroButton
import com.loroai.app.kit.LoroSpinner
import com.loroai.app.kit.LoroText
import com.loroai.app.kit.MascotBadge
import com.loroai.app.kit.Motion
import com.loroai.app.kit.Palette
import com.loroai.app.kit.Radius
import com.loroai.app.kit.Screen
import com.loroai.app.kit.Sizes
import com.loroai.app.kit.Space
import com.loroai.app.kit.TypeStyle
import com.loroai.app.kit.WizardBar
import com.loroai.app.kit.rememberHaptics
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlin.math.PI
import kotlin.math.sin

// "Continue with phone": the number, then the six boxes for the code that was texted. The same two
// screens sign someone in or start their account; which one it was comes back in `onResult`.

/**
 * `onResult` gets the server's answer to a correct code: `status` "signed_in" (the caller refreshes
 * the app), "new" (the sign-up questions, with the proof), or "link" (the email sign-in, with the
 * proof). `onBack` leaves from the number screen. `onEmail` is the way out when texting can't be
 * used: the email sign-in.
 */
@Composable
fun PhoneSignInFlow(service: LoroService, lang: Lang, onResult: (PhoneVerify) -> Unit, onBack: () -> Unit, onEmail: () -> Unit) {
  val model = remember(service, lang) { PhoneSignInModel(service, lang) }
  PhoneSignInFlow(model, onResult, onBack, onEmail)
}

/** The same two screens over a model made by the caller, so they can open at either one. */
@Composable
fun PhoneSignInFlow(model: PhoneSignInModel, onResult: (PhoneVerify) -> Unit, onBack: () -> Unit, onEmail: () -> Unit) {
  SideEffect { model.onResult = onResult }
  val back: () -> Unit = {
    if (model.stage == PhoneSignInModel.Stage.CODE) model.changeNumber() else onBack()
  }
  BackHandler(enabled = !model.code.isChecking, onBack = back)
  Screen {
    Column(Modifier.fillMaxSize()) {
      // Two steps here and the questions (or the app) after them: the bar never reads "finished".
      WizardBar(
        step = model.stage.ordinal + 1, of = 3, canGoBack = !model.code.isChecking, onBack = back,
        backLabel = model.words("Atrás", "Back"),
      )
      StepStage(model.stage, { it.ordinal }, Modifier.weight(1f)) { stage ->
        when (stage) {
          PhoneSignInModel.Stage.NUMBER -> PhoneNumberPage(model, onEmail)
          PhoneSignInModel.Stage.CODE -> PhoneCodePage(model)
        }
      }
    }
  }
}

// MARK: The number

@Composable
private fun PhoneNumberPage(model: PhoneSignInModel, onEmail: () -> Unit) {
  val w = model.words
  val scope = rememberCoroutineScope()
  val haptics = rememberHaptics()
  val focus = remember { FocusRequester() }
  val send: () -> Unit = {
    scope.launch {
      if (model.send()) {
        haptics.success()
      } else if (model.errorCode == "phone_invalid") {
        haptics.warning()
      } else if (model.errorCode != null) {
        haptics.error()
      }
    }
  }
  val frozen = LocalFrozenAt.current != null
  LaunchedEffect(Unit) {
    // The keypad comes up by itself, once the screen has slid in.
    if (!frozen) {
      delay(450)
      try {
        focus.requestFocus()
      } catch (_: IllegalStateException) {
        // The field left the screen first.
      }
    }
  }
  QuestionStep(
    mood = model.mood(PhoneSignInModel.Stage.NUMBER),
    title = w("¿Cuál es tu celular?", "What's your cell number?"),
    support = w("Te mandamos un código por mensaje de texto.", "We'll text you a code."),
    next = if (model.busy) w("Enviando…", "Sending…") else w("Enviar código", "Send code"),
    canContinue = model.ready, busy = model.busy, onNext = send,
  ) {
    PhoneField(
      label = w("Celular", "Cell"), value = model.number, onValueChange = { model.numberEdited(it) },
      reshape = { old, new -> PhoneEntry.edited(old, new) },
      placeholder = "(201) 555-0123", big = true, focusRequester = focus, onSubmit = send,
    )
    val note = model.note
    if (note != null) {
      ErrorNote(note)
      if (PhoneNumberPageRules.offersEmail(model.errorCode)) {
        Appear {
          LoroButton(w("Continuar con correo", "Continue with email"), onClick = onEmail, kind = ButtonKind.Quiet, size = ButtonSize.Regular)
        }
      }
    }
    LoroText(
      w("Solo celulares de Estados Unidos y Canadá. Pueden aplicar cargos de tu compañía por el mensaje.", "US and Canadian cell numbers only. Your carrier's message rates may apply."),
      TypeStyle.Caption, Palette.muted,
    )
  }
}

// MARK: The code

@Composable
private fun PhoneCodePage(model: PhoneSignInModel) {
  val w = model.words
  val scope = rememberCoroutineScope()
  val haptics = rememberHaptics()
  val focus = remember { FocusRequester() }
  // The countdown: once a second the screen looks at the clock again.
  var tick by remember { mutableIntStateOf(0) }
  LaunchedEffect(Unit) {
    while (true) {
      delay(1000)
      tick += 1
    }
  }
  val left = if (tick >= 0) model.secondsLeft() else 0
  val frozenAt = LocalFrozenAt.current
  LaunchedEffect(Unit) {
    if (frozenAt == null) {
      delay(450)
      try {
        focus.requestFocus()
      } catch (_: IllegalStateException) {
        // The boxes left the screen first.
      }
    }
  }
  // After a refusal the boxes are empty again: the keypad should still be there to type into.
  LaunchedEffect(model.code.shakes) {
    if (model.code.shakes > 0) {
      try {
        focus.requestFocus()
      } catch (_: IllegalStateException) {
        // The boxes left the screen first.
      }
    }
  }
  Column(
    modifier = Modifier
      .fillMaxSize()
      .verticalScroll(rememberScrollState())
      .padding(horizontal = Space.screen)
      .padding(top = Space.md, bottom = Space.xl),
    verticalArrangement = Arrangement.spacedBy(Space.lg),
  ) {
    Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(Space.sm)) {
      MascotBadge(model.mood(PhoneSignInModel.Stage.CODE), diameter = 76.dp, frozenAt = frozenAt)
      Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(Space.xxs)) {
        LoroText(w("Escribe el código", "Enter the code"), TypeStyle.Title, modifier = Modifier.semantics { heading() })
        LoroText(PhoneWords.sentTo(model.sentTo, w), TypeStyle.Support, Palette.muted)
      }
    }
    Column(verticalArrangement = Arrangement.spacedBy(Space.sm)) {
      CodeBoxes(
        entry = model.code,
        label = w("Código de 6 dígitos", "6-digit code"),
        focus = focus,
        onType = { text ->
          val full = model.typed(text)
          if (full != null) {
            scope.launch {
              if (model.check(full)) haptics.success() else haptics.error()
            }
          }
        },
      )
      if (model.code.isChecking || model.code.isAccepted) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.xs)) {
          LoroSpinner(size = 18.dp)
          LoroText(w("Revisando…", "Checking…"), TypeStyle.Support, Palette.muted)
        }
      }
      val note = model.codeNote
      if (note != null) ErrorNote(note)
    }
    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(Space.xxs)) {
      // "Reenviar código", counting down the seconds until it can be pressed.
      LoroButton(
        PhoneWords.resend(left, w),
        onClick = {
          scope.launch {
            if (model.resend()) haptics.success() else haptics.error()
          }
        },
        kind = ButtonKind.Quiet, size = ButtonSize.Regular, busy = model.busy,
        enabled = left == 0 && !model.code.isChecking && !model.code.isAccepted,
      )
      LoroButton(
        w("Cambiar número", "Change number"), onClick = { model.changeNumber() },
        kind = ButtonKind.Quiet, size = ButtonSize.Compact, fill = false, enabled = !model.code.isChecking,
      )
    }
  }
}

/**
 * Six boxes over one real text field. The field is what the keypad, pasting and the code from the
 * text message type into; it is see-through, and the boxes show what it holds.
 */
@Composable
private fun CodeBoxes(entry: CodeEntry, label: String, focus: FocusRequester, onType: (String) -> Unit) {
  val compact = LocalCompact.current
  val reduce = LocalReduceMotion.current
  var focused by remember { mutableStateOf(false) }
  // A quick side-to-side shake each time a code is refused: three swings, ending where it began.
  val shake = remember { Animatable(0f) }
  LaunchedEffect(entry.shakes) {
    if (entry.shakes > 0 && !reduce) {
      shake.snapTo(0f)
      shake.animateTo(1f, Motion.lively())
    }
  }
  val shape = RoundedCornerShape(Radius.md)
  val refused = entry.errorCode != null
  Box(
    modifier = Modifier
      .fillMaxWidth()
      .graphicsLayer { translationX = Space.xs.toPx() * sin(shake.value * PI * 6).toFloat() },
  ) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(Space.xs, Alignment.CenterHorizontally)) {
      for (i in 0 until CodeEntry.LENGTH) {
        val active = entry.activeBox == i && focused
        val line = if (refused) Palette.bad else if (active) Palette.green else Palette.line
        Box(
          modifier = Modifier
            .weight(1f, fill = false)
            .widthIn(max = 56.dp)
            .fillMaxWidth()
            .height(if (compact) Sizes.field else Sizes.field + Space.sm)
            .background(Palette.surface, shape)
            .border(if (active || refused) 2.dp else 1.dp, line, shape),
          contentAlignment = Alignment.Center,
        ) {
          LoroText(if (i < entry.digits.length) entry.digits[i].toString() else " ", TypeStyle.Figure, maxLines = 1)
        }
      }
    }
    BasicTextField(
      value = entry.digits,
      onValueChange = onType,
      modifier = Modifier
        .matchParentSize()
        .focusRequester(focus)
        .onFocusChanged { focused = it.isFocused }
        .semantics {
          contentDescription = label
          contentType = ContentType.SmsOtpCode
        },
      textStyle = TextStyle(color = Color.Transparent),
      keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword, imeAction = ImeAction.Done),
      singleLine = true,
      cursorBrush = SolidColor(Color.Transparent),
    )
  }
}
