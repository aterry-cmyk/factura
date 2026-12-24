package com.loroai.app.create

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.loroai.app.data.Answer
import com.loroai.app.data.FollowUp
import com.loroai.app.kit.ButtonKind
import com.loroai.app.kit.ButtonSize
import com.loroai.app.kit.Chip
import com.loroai.app.kit.LocalCompact
import com.loroai.app.kit.LoroButton
import com.loroai.app.kit.LoroField
import com.loroai.app.kit.LoroMood
import com.loroai.app.kit.LoroText
import com.loroai.app.kit.Motion
import com.loroai.app.kit.Palette
import com.loroai.app.kit.Screen
import com.loroai.app.kit.Space
import com.loroai.app.kit.TypeStyle
import com.loroai.app.kit.WizardBar
import kotlinx.coroutines.launch
import kotlin.math.max

// Loro's one to three quick questions, one at a time: tap an answer, type another, or skip. When
// the last one is answered he writes the document again with the answers (the second pass).
// (native/Sources/LoroCreate/QuestionsView.swift)

@Composable
fun QuestionsScreen(model: CreateModel, onClose: () -> Unit) {
  val t = CreateText(model.lang)
  val scope = rememberCoroutineScope()
  val questions = model.questions
  val writing = model.phase == CreatePhase.Writing
  var index by remember { mutableIntStateOf(0) }
  var answers by remember { mutableStateOf(model.questions.map { "" }) }
  var other by remember { mutableStateOf("") }
  var goingBack by remember { mutableStateOf(false) }

  fun finish(given: List<String>) {
    val list = questions.mapIndexed { i, q -> Answer(question = q.question, answer = given.getOrElse(i) { "" }) }
    scope.launch { model.answer(list) }
  }

  // One answer in (empty skips it); after the last, Loro writes.
  fun answer(value: String) {
    if (index !in questions.indices || writing) return
    val next = answers.toMutableList()
    while (next.size < questions.size) next.add("")
    next[index] = CreateRules.trimmed(value)
    answers = next
    other = ""
    goingBack = false
    if (index + 1 < questions.size) {
      index += 1
    } else {
      finish(next)
    }
  }

  fun back() {
    if (index <= 0) {
      onClose()
      return
    }
    goingBack = true
    other = ""
    index -= 1
  }

  // The system's back does what the arrow does; while Loro writes there is nothing to go back to.
  BackHandler(enabled = true) {
    if (!writing) back()
  }

  Screen {
    Column(Modifier.fillMaxSize()) {
      WizardBar(
        step = index + 1,
        of = max(questions.size, 1),
        canGoBack = !writing,
        onBack = { back() },
        backLabel = t.back,
        trailingTitle = if (writing) null else t.skip,
        onTrailing = { answer("") },
      )
      if (writing) {
        WritingState(t)
      } else if (index in questions.indices) {
        LoroText(
          "${t.detailsTitle} · ${index + 1} ${t.of} ${questions.size}",
          TypeStyle.Caption, Palette.muted,
          modifier = Modifier.padding(horizontal = Space.screen).padding(top = Space.xs).semantics { heading() },
          maxLines = 1, weight = FontWeight.SemiBold, shrink = true,
        )
        AnimatedContent(
          targetState = index,
          transitionSpec = { Motion.step(!goingBack) },
          modifier = Modifier.weight(1f).fillMaxWidth(),
          label = "question",
        ) { i ->
          val q = questions.getOrNull(i)
          if (q != null) {
            Question(
              q = q,
              mood = if (i % 2 == 0) LoroMood.Curious else LoroMood.Attentive,
              t = t,
              picked = answers.getOrElse(i) { "" },
              other = other,
              onOther = { other = it },
              error = model.questionError,
              onAnswer = { answer(it) },
              onSkipAll = { finish(answers.mapIndexed { n, a -> if (n < index) a else "" }) },
            )
          }
        }
      }
    }
  }
}

@Composable
private fun Question(
  q: FollowUp,
  mood: LoroMood,
  t: CreateText,
  picked: String,
  other: String,
  onOther: (String) -> Unit,
  error: String?,
  onAnswer: (String) -> Unit,
  onSkipAll: () -> Unit,
) {
  val typed = CreateRules.trimmed(other).isNotEmpty()
  QuestionStep(
    mood = mood,
    title = q.question,
    next = t.next,
    canContinue = typed,
    onNext = { onAnswer(other) },
  ) {
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Space.md)) {
      if (q.options.isNotEmpty()) {
        Wrap(spacing = Space.xs, lineSpacing = Space.xxs) {
          for (option in q.options) {
            Chip(option, onClick = { onAnswer(option) }, on = picked == option)
          }
        }
      }
      LoroField(
        label = t.otherAnswerLabel,
        value = other,
        onValueChange = onOther,
        placeholder = t.otherAnswer,
        onSubmit = { if (typed) onAnswer(other) },
      )
      LoroText(t.detailsHint, TypeStyle.Caption, Palette.muted)
      if (error != null) Note(error, NoteTone.Bad)
      LoroButton(t.skipAll, onClick = onSkipAll, kind = ButtonKind.Quiet, size = ButtonSize.Regular)
    }
  }
}

/** While the second pass runs: Loro writing, and a line saying so. */
@Composable
private fun WritingState(t: CreateText) {
  val compact = LocalCompact.current
  Column(
    modifier = Modifier.fillMaxSize(),
    horizontalAlignment = Alignment.CenterHorizontally,
    verticalArrangement = Arrangement.spacedBy(Space.sm),
  ) {
    Spacer(Modifier.weight(1f))
    LoroStage(LoroMood.Thinking, side = if (compact) 136.dp else 208.dp)
    Box(Modifier.height(Space.xl), contentAlignment = Alignment.Center) { WritingDots() }
    LoroText(
      t.writingInvoice, TypeStyle.BodyStrong, Palette.muted,
      modifier = Modifier.padding(horizontal = Space.xl),
      align = TextAlign.Center,
    )
    Spacer(Modifier.weight(2f))
  }
}
