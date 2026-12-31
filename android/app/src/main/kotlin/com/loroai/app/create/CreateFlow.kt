package com.loroai.app.create

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.AlertDialog
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalFocusManager
import com.loroai.app.data.DocKind
import com.loroai.app.kit.ButtonKind
import com.loroai.app.kit.ButtonSize
import com.loroai.app.kit.LoroButton
import com.loroai.app.kit.LoroText
import com.loroai.app.kit.Motion
import com.loroai.app.kit.Palette
import com.loroai.app.kit.TypeStyle
import com.loroai.app.kit.rememberHaptics
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

// What the app shows from the moment the words are sent until the document is saved:
// Loro reading → his questions (if any) → the review page (→ its details). Voice hands over
// part-way in. (native/Sources/LoroCreate/CreateFlow.swift)

/** Where the flow begins. */
sealed class CreateStart {
  /** Text typed on Home: Loro reads it here. `kind` is the kind picked on Home, if any. */
  data class Typed(val text: String, val kind: DocKind? = null) : CreateStart()

  /**
   * Something `CreateModel.understand` / `answer` already returned (the voice conversation):
   * `Questions` opens the questions, `Ready` the review, anything else says what went wrong.
   */
  data class Outcome(val outcome: CreateOutcome) : CreateStart()

  /** "Escribir a mano": straight to review with one empty line. */
  data class ByHand(val kind: DocKind? = null) : CreateStart()

  /** A saved document being changed: the model already holds it, on the review page. */
  data object Editing : CreateStart()
}

private enum class Stage { Thinking, Questions, Review, Terms }

@Composable
fun CreateFlow(model: CreateModel, start: CreateStart, onSaved: (String) -> Unit, onClose: () -> Unit, reviewStartsAt: Int = 0) {
  val t = CreateText(model.lang)
  val scope = rememberCoroutineScope()
  val haptics = rememberHaptics()
  val focus = LocalFocusManager.current
  var asking by remember(model) { mutableStateOf(false) }
  var termsOpen by remember(model) { mutableStateOf(false) }
  // The review page's place and what is open on it, kept while its details are on screen.
  // (`reviewStartsAt` is for pictures of the lower part of the page: how far down it opens, in pixels.)
  val reviewScroll = rememberScrollState(initial = reviewStartsAt)
  var contactOpen by remember(model) { mutableStateOf(false) }
  var reviewSeen by remember(model) { mutableStateOf(false) }

  val phase = model.phase
  val stage: Stage = when (phase) {
    is CreatePhase.Idle -> if (start is CreateStart.ByHand) Stage.Review else Stage.Thinking
    is CreatePhase.Thinking, is CreatePhase.Stopped -> Stage.Thinking
    is CreatePhase.Questions, is CreatePhase.Writing -> Stage.Questions
    is CreatePhase.Review -> if (termsOpen) Stage.Terms else Stage.Review
  }
  val stopped: CreateOutcome? = if (phase is CreatePhase.Stopped) phase.outcome else null

  // The words on screen while Loro reads: the model's once it has them, else the ones typed.
  val words: String = when {
    model.draft.transcript.isNotEmpty() -> model.draft.transcript
    start is CreateStart.Typed -> CreateRules.trimmed(start.text)
    else -> ""
  }

  // Leaving asks first once there's a draft that would be lost.
  val close: () -> Unit = {
    if (model.hasWork) {
      haptics.warning()
      asking = true
    } else {
      onClose()
    }
  }

  val save: () -> Unit = {
    scope.launch {
      when (val result = model.save()) {
        is SaveResult.Saved -> {
          haptics.success()
          // A beat to see Loro celebrate, then on to the document.
          delay(1100)
          onSaved(result.id)
        }
        is SaveResult.Refused -> haptics.error()
      }
    }
  }

  LaunchedEffect(model) {
    when (start) {
      // Only when nothing has been asked yet: coming back to this view never sends it twice.
      is CreateStart.Typed -> if (model.phase == CreatePhase.Idle) model.understand(start.text, start.kind, spoken = false)
      is CreateStart.Outcome -> if (model.phase == CreatePhase.Idle || model.phase == CreatePhase.Thinking) model.adopt(start.outcome)
      is CreateStart.ByHand -> if (model.phase == CreatePhase.Idle) model.startByHand(start.kind)
      // The model was made with the document on it: nothing to ask Loro.
      CreateStart.Editing -> {}
    }
  }
  // Moving on puts the keyboard away.
  LaunchedEffect(stage) { focus.clearFocus() }

  // The questions page handles the system's back itself (it is composed later, so it wins).
  BackHandler(enabled = true) {
    if (stage == Stage.Terms) termsOpen = false else close()
  }

  Box(Modifier.fillMaxSize().background(Palette.page)) {
    AnimatedContent(
      targetState = stage,
      transitionSpec = { Motion.step(targetState.ordinal >= initialState.ordinal) },
      modifier = Modifier.fillMaxSize(),
      label = "create",
    ) { s ->
      when (s) {
        Stage.Thinking -> ThinkingScreen(
          words = words,
          lang = model.lang,
          stopped = stopped,
          notice = model.notice,
          onRetry = { scope.launch { model.understand(words, model.chosenKind, spoken = false) } },
          onByHand = { model.startByHand() },
          onClose = close,
        )
        Stage.Questions -> QuestionsScreen(model = model, onClose = close)
        Stage.Review -> ReviewScreen(
          model = model,
          scroll = reviewScroll,
          contactOpen = contactOpen,
          onContactOpen = { contactOpen = true },
          animateIn = !reviewSeen,
          onArrived = { reviewSeen = true },
          onOpenTerms = { termsOpen = true },
          onSave = save,
          onClose = close,
        )
        Stage.Terms -> TermsScreen(model = model, onDone = { termsOpen = false })
      }
    }
  }

  if (asking) {
    AlertDialog(
      onDismissRequest = { asking = false },
      confirmButton = {
        LoroButton(
          t.leave,
          onClick = {
            asking = false
            onClose()
          },
          kind = ButtonKind.Danger, size = ButtonSize.Compact, fill = false,
        )
      },
      dismissButton = {
        LoroButton(t.stay, onClick = { asking = false }, kind = ButtonKind.Quiet, size = ButtonSize.Compact, fill = false)
      },
      title = { LoroText(t.leaveTitle(model.draft.kind), TypeStyle.Heading) },
      text = { LoroText(t.leaveMessage, TypeStyle.Body, Palette.muted) },
      containerColor = Palette.surface,
    )
  }
}
