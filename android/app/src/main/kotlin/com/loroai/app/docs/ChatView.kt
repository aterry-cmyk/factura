package com.loroai.app.docs

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.loroai.app.data.*
import com.loroai.app.kit.*
import kotlin.math.sin
import kotlinx.coroutines.launch

// Talking with Loro in text: your questions on the right, his answers on the left beside his
// picture, and the box you write in at the bottom.

/** @param onClose leave the chat. */
@Composable
fun ChatView(model: ChatModel, onClose: () -> Unit) {
  val w = Words(model.lang)
  val scope = rememberCoroutineScope()
  val haptics = rememberHaptics()
  val reduce = LocalReduceMotion.current
  val compact = LocalCompact.current
  val scroll = rememberScrollState()
  val source = remember { MutableInteractionSource() }
  val typing by source.collectIsFocusedAsState()
  val turns = model.turns
  val busy = model.busy
  val error = model.error

  LaunchedEffect(reduce) { model.instant = reduce }
  LaunchedEffect(Unit) { model.loadSuggestions() }
  // The list stays at its end as it grows: a new message, Loro thinking, words arriving, the keyboard.
  LaunchedEffect(scroll.maxValue) {
    val end = scroll.maxValue
    // (Before the list is first measured its end isn't known yet.)
    if (end != Int.MAX_VALUE) {
      if (reduce || model.revealing != null) {
        scroll.scrollTo(end)
      } else {
        scroll.animateScrollTo(end)
      }
    }
  }
  BackHandler { onClose() }

  val ask: (String?) -> Unit = { message ->
    scope.launch {
      val had = model.canSend || message != null
      val ok = model.send(message)
      if (!ok && had && model.error != null) haptics.error()
    }
  }

  Screen {
    Column(Modifier.fillMaxSize()) {
      BackBar("Loro", onBack = onClose, backLabel = w("Atrás", "Back")) {
        if (turns.isNotEmpty()) {
          LoroButton(w("Borrar", "Clear"), onClick = { model.clear() }, kind = ButtonKind.Quiet, size = ButtonSize.Compact, fill = false, enabled = !busy)
        }
      }
      Column(
        modifier = Modifier
          .weight(1f)
          .fillMaxWidth()
          .verticalScroll(scroll)
          .padding(horizontal = Space.md, vertical = Space.xs),
        verticalArrangement = Arrangement.spacedBy(Space.sm),
      ) {
        if (turns.isEmpty() && !busy) {
          // Before the first question.
          Column(
            modifier = Modifier.fillMaxWidth().padding(top = if (compact) Space.xs else Space.xl),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(Space.md),
          ) {
            MascotBadge(if (typing) LoroMood.Attentive else LoroMood.Hello, diameter = if (compact) 72.dp else 104.dp)
            LoroText(
              w(
                "Pregúntame lo que quieras de lo que ves aquí: cuánto falta por cobrar, qué sigue, dónde está algo en la app.",
                "Ask me anything about what you see here: what's left to collect, what's next, where something is in the app.",
              ),
              TypeStyle.Body, modifier = Modifier.padding(horizontal = Space.xs), align = TextAlign.Center,
            )
            val suggestions = model.suggestions
            if (suggestions.isNotEmpty()) {
              Flow(modifier = Modifier.fillMaxWidth(), spacing = Space.xxs, centered = true) {
                for (s in suggestions) {
                  Chip(s, onClick = { ask(s) })
                }
              }
            }
          }
        }
        for (turn in turns) {
          ChatBubble(model.text(turn), turn.mine)
        }
        if (busy) {
          ThinkingBubble(w("Loro está pensando…", "Loro is thinking…"))
        }
      }
      AnimatedVisibility(visible = error != null, enter = Motion.riseIn(), exit = Motion.riseOut()) {
        if (error != null) {
          NoticeLine(NoticeKind.Bad, error, Modifier.padding(horizontal = Space.md).padding(top = Space.xs))
        }
      }
      // The box you write in.
      val canSend = model.canSend
      val ring by animateColorAsState(if (typing) Palette.sun else Palette.line, Motion.quick(), label = "composer")
      val shape = RoundedCornerShape(Radius.xl)
      val ink = Palette.ink
      val submit: () -> Unit = { if (model.canSend) ask(null) }
      Row(
        modifier = Modifier
          .fillMaxWidth()
          .background(Palette.page)
          .padding(horizontal = Space.md)
          .padding(top = Space.xs, bottom = Space.sm),
        verticalAlignment = Alignment.Bottom,
        horizontalArrangement = Arrangement.spacedBy(Space.xs),
      ) {
        Box(
          modifier = Modifier
            .weight(1f)
            .heightIn(min = Sizes.field)
            .elevation(Elevation.card, shape)
            .background(Palette.surface, shape)
            .border(if (typing) 2.dp else 1.dp, ring, shape)
            .padding(horizontal = Space.lg, vertical = Space.sm),
          contentAlignment = Alignment.CenterStart,
        ) {
          BasicTextField(
            value = model.draft,
            onValueChange = { model.draft = it },
            modifier = Modifier.fillMaxWidth().semantics { contentDescription = w("Pregúntale a Loro…", "Ask Loro…") },
            textStyle = TypeStyle.Body.textStyle.copy(color = ink),
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Send),
            keyboardActions = KeyboardActions(onSend = { submit() }),
            maxLines = 5,
            interactionSource = source,
            cursorBrush = SolidColor(Palette.green),
            decorationBox = { inner ->
              Box(contentAlignment = Alignment.CenterStart) {
                if (model.draft.isEmpty()) {
                  LoroText(w("Pregúntale a Loro…", "Ask Loro…"), TypeStyle.Body, Palette.muted.copy(alpha = 0.8f), maxLines = 1)
                }
                inner()
              }
            },
          )
        }
        // The keyboard stays up after sending: the next question is usually right behind this one.
        val round = Sizes.field + 4.dp
        Pressable(
          onClick = submit,
          enabled = canSend,
          amount = 0.92f,
          modifier = Modifier.semantics { contentDescription = w("Enviar", "Send") },
        ) {
          Box(
            modifier = Modifier
              .size(round)
              .then(if (canSend) Modifier.elevation(Elevation.card, CircleShape) else Modifier)
              .background(if (canSend) Palette.forest else Palette.surfaceSoft, CircleShape),
            contentAlignment = Alignment.Center,
          ) {
            LoroGlyph(LoroIcon.Up, tint = if (canSend) Palette.onForest else Palette.muted, size = 24.dp)
          }
        }
      }
    }
  }
}

// MARK: Bubbles

/** Round everywhere except the corner that points at who said it. */
private fun bubbleShape(mine: Boolean): RoundedCornerShape = RoundedCornerShape(
  topStart = Radius.lg,
  topEnd = Radius.lg,
  bottomEnd = if (mine) Space.xxs else Radius.lg,
  bottomStart = if (mine) Radius.lg else Space.xxs,
)

/** One message. Yours: forest, on the right. Loro's: a white card on the left, with his picture. */
@Composable
internal fun ChatBubble(text: String, mine: Boolean, modifier: Modifier = Modifier) {
  val shape = bubbleShape(mine)
  Row(
    modifier = modifier.fillMaxWidth(),
    verticalAlignment = Alignment.Bottom,
    horizontalArrangement = if (mine) Arrangement.End else Arrangement.Start,
  ) {
    if (mine) {
      Spacer(Modifier.width(Space.xxxl))
    } else {
      MascotBadge(LoroMood.Idle, diameter = 28.dp, frozenAt = 0.0)
      Spacer(Modifier.width(Space.xs))
    }
    // A readable line: a bubble never grows wider than a paragraph should.
    Box(
      modifier = Modifier
        .weight(1f, fill = false)
        .widthIn(max = 360.dp)
        .background(if (mine) Palette.forest else Palette.surface, shape)
        .border(1.dp, if (mine) Color.Transparent else Palette.line.copy(alpha = 0.7f), shape)
        .padding(horizontal = Space.md, vertical = Space.sm)
        .semantics(mergeDescendants = true) { contentDescription = if (mine) text else "Loro: $text" },
    ) {
      SelectionContainer {
        LoroText(text, TypeStyle.Body, if (mine) Palette.onForest else Palette.ink)
      }
    }
    if (!mine) Spacer(Modifier.width(Space.xl))
  }
}

/** Loro's bubble while he works out the answer: three dots taking turns. */
@Composable
internal fun ThinkingBubble(label: String, modifier: Modifier = Modifier) {
  val shape = bubbleShape(false)
  Row(
    modifier = modifier.fillMaxWidth().clearAndSetSemantics { contentDescription = label },
    verticalAlignment = Alignment.Bottom,
    horizontalArrangement = Arrangement.spacedBy(Space.xs),
  ) {
    MascotBadge(LoroMood.Thinking, diameter = 28.dp)
    Box(
      modifier = Modifier
        .heightIn(min = Sizes.tap)
        .background(Palette.surface, shape)
        .border(1.dp, Palette.line.copy(alpha = 0.7f), shape)
        .padding(horizontal = Space.md, vertical = Space.sm),
      contentAlignment = Alignment.Center,
    ) {
      TypingDots()
    }
  }
}

/** Three dots that rise one after another. Still when the phone is set to remove animations. */
@Composable
internal fun TypingDots(modifier: Modifier = Modifier) {
  val reduce = LocalReduceMotion.current
  var t by remember { mutableStateOf(0.5) }
  if (!reduce) {
    LaunchedEffect(Unit) {
      val start = withFrameNanos { it }
      while (true) {
        withFrameNanos { t = (it - start) / 1_000_000_000.0 }
      }
    }
  }
  val dot = Palette.muted
  Row(modifier = modifier, horizontalArrangement = Arrangement.spacedBy(5.dp), verticalAlignment = Alignment.CenterVertically) {
    for (i in 0 until 3) {
      val p = (sin(t * 5.5 - i * 0.9) + 1) / 2
      Box(
        Modifier
          .offset(y = (-3 * p + 1.5).dp)
          .size(8.dp)
          .alpha((0.35 + 0.65 * p).toFloat())
          .background(dot, CircleShape),
      )
    }
  }
}
