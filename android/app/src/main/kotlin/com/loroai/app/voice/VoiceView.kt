package com.loroai.app.voice

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.loroai.app.data.DocKind
import com.loroai.app.data.Words
import com.loroai.app.kit.Elevation
import com.loroai.app.kit.IconLook
import com.loroai.app.kit.LoroGlyph
import com.loroai.app.kit.LoroIcon
import com.loroai.app.kit.LoroIconButton
import com.loroai.app.kit.LoroText
import com.loroai.app.kit.Mascot
import com.loroai.app.kit.Motion
import com.loroai.app.kit.Palette
import com.loroai.app.kit.Pressable
import com.loroai.app.kit.Radius
import com.loroai.app.kit.Screen
import com.loroai.app.kit.Sizes
import com.loroai.app.kit.Space
import com.loroai.app.kit.TypeStyle
import com.loroai.app.kit.elevation
import com.loroai.app.kit.rememberHaptics

// Talking with Loro, full screen. He is the screen: he leans in while you talk, rocks while he
// thinks, and moves with his own voice. Every state looks different, so you always know whose
// turn it is. The iPhone app's VoiceView.swift, screen for screen.

/**
 * The voice screen. It only draws [state]; the conversation itself lives in the session that
 * feeds it. [onKind] is the choice at the top (null = Loro decides). [frozenAt] holds Loro and the
 * sound still, for pictures.
 */
@Composable
fun VoiceView(
  state: VoiceState,
  onKind: (DocKind?) -> Unit,
  actions: VoiceActions,
  modifier: Modifier = Modifier,
  frozenAt: Double? = null,
) {
  val w = Words(state.lang)
  // The system's back does what the X does.
  BackHandler { actions.close() }
  Screen(modifier) {
    // Loro takes what's left after the words and the buttons, within limits, so nothing is
    // pushed off a small phone.
    BoxWithConstraints(Modifier.fillMaxSize()) {
      val short = maxHeight < 620.dp
      val side = VoiceShapes.stageSide(maxHeight.value.toDouble(), maxWidth.value.toDouble(), Space.xxl.value.toDouble()).dp
      val big = if (short) 68.dp else 80.dp
      val wordsMin = if (short) 56.dp else 96.dp
      Column(
        modifier = Modifier.fillMaxSize().padding(bottom = Space.sm),
        horizontalAlignment = Alignment.CenterHorizontally,
      ) {
        VoiceTop(state.kind, w, onKind, actions.close)
        Column(
          modifier = Modifier.weight(1f).fillMaxWidth().padding(vertical = Space.xs),
          horizontalAlignment = Alignment.CenterHorizontally,
          verticalArrangement = Arrangement.SpaceEvenly,
        ) {
          VoiceStage(state, w, side, actions, frozenAt)
          VoiceWordsBlock(state, w, Modifier.weight(1f, fill = false).heightIn(min = wordsMin))
        }
        VoiceControls(state, w, big, actions)
      }
    }
  }
}

// MARK: Top — close, and what we're making

@Composable
private fun VoiceTop(kind: DocKind?, w: Words, onKind: (DocKind?) -> Unit, onClose: () -> Unit) {
  Row(
    modifier = Modifier.fillMaxWidth().padding(horizontal = Space.sm),
    horizontalArrangement = Arrangement.spacedBy(Space.xs),
    verticalAlignment = Alignment.CenterVertically,
  ) {
    LoroIconButton(LoroIcon.Close, label = VoiceWording.close(w), onClick = onClose, look = IconLook.Surface)
    Box(Modifier.weight(1f).heightIn(min = Sizes.tap), contentAlignment = Alignment.Center) {
      Box(
        Modifier
          .fillMaxWidth()
          .height(Sizes.buttonCompact + Space.xs)
          .background(Palette.surfaceSoft, RoundedCornerShape(Radius.pill)),
      )
      KindChips(kind, w, onKind)
    }
  }
}

@Composable
private fun KindChips(kind: DocKind?, w: Words, onKind: (DocKind?) -> Unit) {
  Row(Modifier.fillMaxWidth().padding(horizontal = Space.xxs)) {
    KindChip(VoiceWording.kind(null, w), on = kind == null, onClick = { onKind(null) }, modifier = Modifier.weight(1f))
    KindChip(VoiceWording.kind(DocKind.INVOICE, w), on = kind == DocKind.INVOICE, onClick = { onKind(DocKind.INVOICE) }, modifier = Modifier.weight(1f))
    KindChip(VoiceWording.kind(DocKind.ESTIMATE, w), on = kind == DocKind.ESTIMATE, onClick = { onKind(DocKind.ESTIMATE) }, modifier = Modifier.weight(1f))
  }
}

@Composable
private fun KindChip(title: String, on: Boolean, onClick: () -> Unit, modifier: Modifier = Modifier) {
  val haptics = rememberHaptics()
  val fill by animateColorAsState(if (on) Palette.sun else Palette.sun.copy(alpha = 0f), Motion.quick(), label = "kind")
  Pressable(
    onClick = {
      haptics.select()
      onClick()
    },
    modifier = modifier.heightIn(min = Sizes.tap).semantics { selected = on },
    tapFeel = false,
  ) {
    Box(
      modifier = Modifier
        .fillMaxWidth()
        .heightIn(min = Sizes.buttonCompact)
        .background(fill, RoundedCornerShape(Radius.pill))
        .padding(horizontal = Space.xs),
      contentAlignment = Alignment.Center,
    ) {
      LoroText(
        title,
        TypeStyle.Caption,
        if (on) Palette.forest else Palette.muted,
        maxLines = 1,
        align = TextAlign.Center,
        weight = if (on) FontWeight.Bold else FontWeight.Medium,
        shrink = true,
      )
    }
  }
}

// MARK: Stage — Loro, and the sound around him

@Composable
private fun VoiceStage(state: VoiceState, w: Words, side: Dp, actions: VoiceActions, frozenAt: Double?) {
  val haptics = rememberHaptics()
  val phase = state.phase
  val label = VoiceWording.loroLabel(phase, w)
  Column(
    horizontalAlignment = Alignment.CenterHorizontally,
    verticalArrangement = Arrangement.spacedBy(Space.sm),
  ) {
    Box(Modifier.size(side), contentAlignment = Alignment.Center) {
      Rings(
        level = state.level,
        open = phase.micOpen,
        speaking = phase is VoicePhase.Speaking,
        frozenAt = frozenAt,
        modifier = Modifier.matchParentSize(),
      )
      // Tap Loro: finish while he listens, cut in while he talks, talk otherwise.
      Pressable(
        onClick = {
          if (phase.micOpen) {
            actions.done()
          } else if (!phase.busy) {
            haptics.mic()
            actions.talk()
          }
        },
        modifier = Modifier.semantics { contentDescription = label },
        enabled = !phase.busy,
        amount = 0.97f,
        tapFeel = false,
      ) {
        Mascot(state.mood, size = side * 0.73f, frozenAt = frozenAt)
      }
    }
    VoiceStatus(state, w, frozenAt)
  }
}

/** The bars or the dots, and the line that says whose turn it is. */
@Composable
private fun VoiceStatus(state: VoiceState, w: Words, frozenAt: Double?) {
  val phase = state.phase
  val color = when (phase) {
    is VoicePhase.Error -> Palette.bad
    is VoicePhase.Done -> Palette.green
    else -> Palette.muted
  }
  Column(
    modifier = Modifier.heightIn(min = 64.dp).padding(horizontal = Space.xl),
    horizontalAlignment = Alignment.CenterHorizontally,
    verticalArrangement = Arrangement.Center,
  ) {
    VoiceMeter(state, frozenAt)
    LoroText(
      VoiceWording.status(state, w),
      TypeStyle.BodyStrong,
      color,
      modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
      align = TextAlign.Center,
    )
  }
}

@Composable
private fun VoiceMeter(state: VoiceState, frozenAt: Double?) {
  val phase = state.phase
  val speaking = phase is VoicePhase.Speaking
  Box(contentAlignment = Alignment.Center) {
    AnimatedVisibility(visible = phase.busy, enter = Motion.popIn(), exit = Motion.popOut()) {
      ThinkingDots(frozenAt, Modifier.padding(bottom = Space.xs))
    }
    AnimatedVisibility(visible = !phase.busy && (phase.micOpen || speaking), enter = Motion.popIn(), exit = Motion.popOut()) {
      Waveform(state.level, if (speaking) Palette.green else Palette.sunDeep, frozenAt, Modifier.padding(bottom = Space.xs))
    }
  }
}

// MARK: Words — his, then Loro's

@Composable
private fun VoiceWordsBlock(state: VoiceState, w: Words, modifier: Modifier = Modifier) {
  val showing = when (VoiceWording.shown(state)) {
    is VoiceShown.Reply -> WORDS_REPLY
    is VoiceShown.Heard -> WORDS_HEARD
    is VoiceShown.Prompt -> WORDS_PROMPT
    is VoiceShown.None -> WORDS_NONE
  }
  Box(modifier.fillMaxWidth().padding(horizontal = Space.xl), contentAlignment = Alignment.TopCenter) {
    AnimatedContent(targetState = showing, transitionSpec = { Motion.fade() }, label = "words") { which ->
      when (which) {
        WORDS_REPLY -> LoroText(state.reply, TypeStyle.Heading, modifier = Modifier.fillMaxWidth(), align = TextAlign.Center)
        WORDS_HEARD -> HeardWords(state.heard, quiet = state.phase.busy)
        WORDS_PROMPT -> LoroText(VoiceWording.prompt(w), TypeStyle.Body, Palette.muted, modifier = Modifier.fillMaxWidth(), align = TextAlign.Center)
        else -> Box(Modifier.fillMaxWidth())
      }
    }
  }
}

/** What he has said: at most five lines, and when there is more, the latest words stay in view. */
@Composable
private fun HeardWords(text: String, quiet: Boolean) {
  val fiveLines = with(LocalDensity.current) { TypeStyle.Heading.textStyle.lineHeight.toDp() } * 5
  Box(
    Modifier
      .fillMaxWidth()
      .heightIn(max = fiveLines)
      .verticalScroll(rememberScrollState(), enabled = false, reverseScrolling = true),
  ) {
    LoroText(text, TypeStyle.Heading, if (quiet) Palette.muted else Palette.ink, modifier = Modifier.fillMaxWidth(), align = TextAlign.Center)
  }
}

// MARK: Controls — type instead, finish, start over

@Composable
private fun VoiceControls(state: VoiceState, w: Words, big: Dp, actions: VoiceActions) {
  val haptics = rememberHaptics()
  val phase = state.phase
  val label = VoiceWording.micLabel(phase, w)
  Row(
    horizontalArrangement = Arrangement.spacedBy(Space.xl),
    verticalAlignment = Alignment.CenterVertically,
  ) {
    LoroIconButton(LoroIcon.Keyboard, label = VoiceWording.type(w), onClick = actions.keyboard, look = IconLook.Surface, diameter = big * 0.7f)
    Pressable(
      onClick = {
        haptics.mic()
        if (phase.micOpen) actions.done() else actions.talk()
      },
      modifier = Modifier.semantics { contentDescription = label },
      enabled = !phase.busy,
      amount = 0.92f,
      tapFeel = false,
    ) {
      MicDisc(open = phase.micOpen, busy = phase.busy, big = big)
    }
    LoroIconButton(
      LoroIcon.Refresh,
      label = VoiceWording.startOver(w),
      onClick = actions.close,
      modifier = Modifier.alpha(if (state.heard.isEmpty()) 0.35f else 1f),
      look = IconLook.Surface,
      diameter = big * 0.7f,
    )
  }
}

/** The big yellow button: a microphone, or a tick while the microphone is open. */
@Composable
private fun MicDisc(open: Boolean, busy: Boolean, big: Dp) {
  val glow = if (busy) Modifier else Modifier.elevation(Elevation.sun, CircleShape)
  Box(
    modifier = Modifier.size(big).then(glow).background(if (busy) Palette.sunSoft else Palette.sun, CircleShape),
    contentAlignment = Alignment.Center,
  ) {
    AnimatedContent(targetState = open, transitionSpec = { Motion.fade() }, label = "mic") { ticking ->
      LoroGlyph(if (ticking) LoroIcon.Check else LoroIcon.Mic, tint = Palette.forest, size = big * 0.42f)
    }
  }
}

private const val WORDS_NONE = 0
private const val WORDS_REPLY = 1
private const val WORDS_HEARD = 2
private const val WORDS_PROMPT = 3
