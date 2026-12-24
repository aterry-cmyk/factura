package com.loroai.app.create

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.loroai.app.data.Lang
import com.loroai.app.kit.ButtonKind
import com.loroai.app.kit.ButtonSize
import com.loroai.app.kit.LocalCompact
import com.loroai.app.kit.LoroButton
import com.loroai.app.kit.LoroMood
import com.loroai.app.kit.LoroText
import com.loroai.app.kit.Motion
import com.loroai.app.kit.Palette
import com.loroai.app.kit.Screen
import com.loroai.app.kit.Space
import com.loroai.app.kit.TypeStyle
import com.loroai.app.kit.arrives
import kotlinx.coroutines.delay

// What the person sees after typing the job and sending it: their own words as a message, and Loro
// answering — a line that changes while he reads, then either the draft (the flow moves on) or,
// if it didn't work, why and what to do next. Never a frozen screen.
// (native/Sources/LoroCreate/ThinkingView.swift)

/**
 * @param stopped null while Loro is still reading; the outcome when understanding stopped.
 * @param notice the on-screen sentence for a `TooLittle` outcome.
 */
@Composable
fun ThinkingScreen(
  words: String,
  lang: Lang,
  stopped: CreateOutcome?,
  notice: String,
  onRetry: () -> Unit,
  onByHand: () -> Unit,
  onClose: () -> Unit,
) {
  Screen {
    ThinkingPage(words, lang, stopped, notice, onRetry, onByHand, onClose)
  }
}

/** The page itself, inside `Screen` so it can read `LocalCompact`. */
@Composable
private fun ThinkingPage(
  words: String,
  lang: Lang,
  stopped: CreateOutcome?,
  notice: String,
  onRetry: () -> Unit,
  onByHand: () -> Unit,
  onClose: () -> Unit,
) {
  val t = CreateText(lang)
  val compact = LocalCompact.current
  val lines = t.thinkLines
  var line by remember { mutableIntStateOf(0) }
  var shown by remember { mutableStateOf(false) }
  LaunchedEffect(Unit) { shown = true }
  LaunchedEffect(stopped) {
    // One line every second and a half, stopping on the last, like the web.
    if (stopped != null) return@LaunchedEffect
    line = 0
    while (line < lines.size - 1) {
      delay(1500)
      line += 1
    }
  }

  val mood: LoroMood = when (stopped) {
    null -> LoroMood.Thinking
    is CreateOutcome.TooLittle -> LoroMood.Curious
    is CreateOutcome.NotSetUp -> LoroMood.Attentive
    else -> LoroMood.Sorry
  }
  val message: String? = when (stopped) {
    null, is CreateOutcome.Questions, is CreateOutcome.Ready -> null
    is CreateOutcome.TooLittle -> if (notice.isEmpty()) stopped.sayThis else notice
    is CreateOutcome.Failed -> stopped.message
    is CreateOutcome.NotSetUp -> stopped.message
  }

  Column(Modifier.fillMaxSize()) {
    CreateTop(lang = lang, close = onClose)
    if (words.isNotEmpty()) {
      MyMessage(
        words,
        modifier = Modifier.padding(horizontal = Space.screen).padding(top = Space.xs).arrives(0, shown),
        lines = if (compact) 3 else 6,
      )
    }
    Spacer(Modifier.weight(1f).heightIn(min = Space.sm))
    // Loro, the way he looks on the voice screen while he works, and his answer under him.
    Column(
      modifier = Modifier.fillMaxWidth().arrives(1, shown),
      horizontalAlignment = Alignment.CenterHorizontally,
      verticalArrangement = Arrangement.spacedBy(Space.sm),
    ) {
      LoroStage(mood, side = if (compact) 136.dp else 208.dp)
      Box(
        modifier = Modifier.fillMaxWidth().heightIn(min = 64.dp).padding(horizontal = Space.xl),
        contentAlignment = Alignment.TopCenter,
      ) {
        if (message != null) {
          LoroText(message, TypeStyle.BodyStrong, align = TextAlign.Center)
        } else {
          Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(Space.xs)) {
            Box(Modifier.height(Space.xl), contentAlignment = Alignment.Center) { WritingDots() }
            AnimatedContent(targetState = line.coerceIn(0, lines.size - 1), transitionSpec = { Motion.fade() }, label = "line") { i ->
              LoroText(lines[i], TypeStyle.BodyStrong, Palette.muted, maxLines = 2, align = TextAlign.Center)
            }
          }
        }
      }
    }
    Spacer(Modifier.weight(1.4f).heightIn(min = Space.sm))
    // What to do next, with the most useful one as the main button.
    AnimatedVisibility(visible = stopped != null, enter = Motion.riseIn(), exit = Motion.riseOut()) {
      Column(
        modifier = Modifier.fillMaxWidth().background(Palette.page).padding(horizontal = Space.screen, vertical = Space.sm),
        verticalArrangement = Arrangement.spacedBy(Space.xs),
      ) {
        when (stopped) {
          is CreateOutcome.Failed -> {
            LoroButton(t.tryAgain, onClick = onRetry)
            LoroButton(t.byHand, onClick = onByHand, kind = ButtonKind.Quiet, size = ButtonSize.Regular)
          }
          is CreateOutcome.NotSetUp -> LoroButton(t.byHand, onClick = onByHand)
          else -> {
            LoroButton(t.goBack, onClick = onClose)
            LoroButton(t.byHand, onClick = onByHand, kind = ButtonKind.Quiet, size = ButtonSize.Regular)
          }
        }
      }
    }
  }
}
