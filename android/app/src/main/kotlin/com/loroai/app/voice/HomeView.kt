package com.loroai.app.voice

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.loroai.app.data.Greeting
import com.loroai.app.data.Words
import com.loroai.app.kit.ButtonKind
import com.loroai.app.kit.ButtonSize
import com.loroai.app.kit.Card
import com.loroai.app.kit.CardTone
import com.loroai.app.kit.Elevation
import com.loroai.app.kit.IconLook
import com.loroai.app.kit.LocalCompact
import com.loroai.app.kit.LoroButton
import com.loroai.app.kit.LoroGlyph
import com.loroai.app.kit.LoroIcon
import com.loroai.app.kit.LoroIconButton
import com.loroai.app.kit.LoroMood
import com.loroai.app.kit.LoroText
import com.loroai.app.kit.MascotBadge
import com.loroai.app.kit.Motion
import com.loroai.app.kit.Palette
import com.loroai.app.kit.Pressable
import com.loroai.app.kit.Radius
import com.loroai.app.kit.Screen
import com.loroai.app.kit.SectionLabel
import com.loroai.app.kit.Sizes
import com.loroai.app.kit.Space
import com.loroai.app.kit.TypeStyle
import com.loroai.app.kit.arrives
import com.loroai.app.kit.elevation
import com.loroai.app.kit.rememberHaptics

// Home: Loro, one question, and the fastest way to answer it — talk, or type.
// The iPhone app's HomeView.swift, screen for screen.

/**
 * Home. [state] is what it draws and [onState] takes every change (the typed text): keep it in a
 * `mutableStateOf` and pass `{ home = it }`. [frozenAt] holds Loro still and [hour] fixes the
 * greeting, for pictures.
 */
@Composable
fun HomeView(
  state: HomeState,
  onState: (HomeState) -> Unit,
  actions: HomeActions,
  modifier: Modifier = Modifier,
  frozenAt: Double? = null,
  hour: Int? = null,
) {
  val w = Words(state.lang)
  val focus = remember { FocusRequester() }
  var typing by remember { mutableStateOf(false) }
  var shown by remember { mutableStateOf(false) }
  LaunchedEffect(Unit) { shown = true }
  val visible = shown || frozenAt != null
  val hasText = state.hasText
  // The card stays drawn while it slides away, after the work it was about is gone.
  val lastResume = remember { arrayOfNulls<HomeState.Resume>(1) }
  if (state.resume != null) lastResume[0] = state.resume
  val resume = state.resume ?: lastResume[0]
  val focusManager = LocalFocusManager.current
  val scroll = rememberScrollState()
  // Scrolling puts the keyboard away, and so does the system's back once the keyboard is down.
  LaunchedEffect(scroll.isScrollInProgress) {
    if (scroll.isScrollInProgress && typing) focusManager.clearFocus()
  }
  BackHandler(enabled = typing) { focusManager.clearFocus() }

  Screen(modifier) {
    val compact = LocalCompact.current
    Column(Modifier.fillMaxSize()) {
      HomeHeader(state, w, actions, hour)
      Column(
        modifier = Modifier
          .weight(1f)
          .fillMaxWidth()
          .verticalScroll(scroll)
          .padding(horizontal = Space.screen)
          .padding(top = Space.xs, bottom = Space.md),
      ) {
        HomeHero(w, typing, compact, visible, frozenAt)
        AnimatedVisibility(visible = state.resume != null, enter = Motion.riseIn(), exit = Motion.riseOut()) {
          if (resume != null) ResumeCard(resume, w, actions, visible)
        }
        AnimatedVisibility(
          visible = !typing && !hasText && state.examples.isNotEmpty(),
          enter = Motion.riseIn(),
          exit = Motion.riseOut(),
        ) {
          HomeExamples(state.examples, w, visible) { text ->
            onState(state.copy(draft = text))
            try {
              focus.requestFocus()
            } catch (_: Throwable) {
              // The box isn't on screen yet: the text is in it all the same.
            }
          }
        }
      }
      HomeComposer(state, onState, actions, w, typing, { typing = it }, focus)
    }
  }
}

@Composable
private fun HomeHeader(state: HomeState, w: Words, actions: HomeActions, hour: Int?) {
  val greeting = if (hour != null) Greeting.now(w, state.name, hour) else Greeting.now(w, state.name)
  val account = HomeWording.account(w)
  Row(
    modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp).padding(horizontal = Space.screen),
    horizontalArrangement = Arrangement.spacedBy(Space.xs),
    verticalAlignment = Alignment.CenterVertically,
  ) {
    LoroText(greeting, TypeStyle.Heading, modifier = Modifier.weight(1f), maxLines = 1, shrink = true)
    LoroIconButton(LoroIcon.Forum, label = HomeWording.askLoro(w), onClick = actions.chat, look = IconLook.Surface, diameter = 38.dp)
    Pressable(onClick = actions.account, modifier = Modifier.size(Sizes.tap).semantics { contentDescription = account }) {
      Box(Modifier.size(38.dp).background(Palette.forest, CircleShape), contentAlignment = Alignment.Center) {
        LoroText(state.initial, TypeStyle.BodyStrong, Palette.onForest, maxLines = 1)
      }
    }
  }
}

@Composable
private fun HomeHero(w: Words, typing: Boolean, compact: Boolean, visible: Boolean, frozenAt: Double?) {
  Column(
    modifier = Modifier.fillMaxWidth().padding(top = if (compact) 0.dp else Space.md),
    horizontalAlignment = Alignment.CenterHorizontally,
    verticalArrangement = Arrangement.spacedBy(Space.sm),
  ) {
    MascotBadge(
      if (typing) LoroMood.Attentive else LoroMood.Idle,
      diameter = if (compact) 88.dp else 128.dp,
      modifier = Modifier.arrives(0, visible),
      frozenAt = frozenAt,
    )
    Column(
      modifier = Modifier.fillMaxWidth().arrives(1, visible),
      horizontalAlignment = Alignment.CenterHorizontally,
      verticalArrangement = Arrangement.spacedBy(Space.xxs),
    ) {
      LoroText(HomeWording.question(w), TypeStyle.Display, modifier = Modifier.fillMaxWidth(), maxLines = 1, align = TextAlign.Center, shrink = true)
      LoroText(HomeWording.hint(w), TypeStyle.Support, Palette.muted, modifier = Modifier.fillMaxWidth(), align = TextAlign.Center)
    }
  }
}

/** Work he left half done: pick it up, or throw it away. */
@Composable
private fun ResumeCard(resume: HomeState.Resume, w: Words, actions: HomeActions, visible: Boolean) {
  Column(Modifier.fillMaxWidth().arrives(2, visible)) {
    Spacer(Modifier.height(Space.lg))
    Card(tone = CardTone.Sun) {
      ResumeRow(resume, w, actions)
    }
  }
}

@Composable
private fun ResumeRow(resume: HomeState.Resume, w: Words, actions: HomeActions) {
  Row(
    modifier = Modifier.fillMaxWidth(),
    horizontalArrangement = Arrangement.spacedBy(Space.sm),
    verticalAlignment = Alignment.CenterVertically,
  ) {
    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
      LoroText(HomeWording.leftOff(w), TypeStyle.BodyStrong, maxLines = 1, shrink = true)
      LoroText(resume.summary, TypeStyle.Support, Palette.muted, maxLines = 1)
    }
    LoroIconButton(LoroIcon.Close, label = HomeWording.discard(w), onClick = actions.discard, look = IconLook.Plain, diameter = 36.dp)
    LoroButton(HomeWording.resume(w), onClick = actions.resume, kind = ButtonKind.Strong, size = ButtonSize.Compact, fill = false)
  }
}

/** Things he could say: a tap puts one in the box, ready to send or change. */
@Composable
private fun HomeExamples(examples: List<String>, w: Words, visible: Boolean, onPick: (String) -> Unit) {
  val haptics = rememberHaptics()
  val shape = RoundedCornerShape(Radius.md)
  Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Space.xs)) {
    Spacer(Modifier.height(Space.lg - Space.xs))
    SectionLabel(HomeWording.forExample(w))
    examples.forEachIndexed { i, text ->
      Pressable(
        onClick = {
          haptics.select()
          onPick(text)
        },
        modifier = Modifier.fillMaxWidth().arrives(3 + i, visible),
        amount = 0.98f,
        tapFeel = false,
      ) {
        ExampleRow(text, shape)
      }
    }
  }
}

@Composable
private fun ExampleRow(text: String, shape: RoundedCornerShape) {
  Row(
    modifier = Modifier
      .fillMaxWidth()
      .heightIn(min = Sizes.field)
      .background(Palette.surface, shape)
      .border(1.dp, Palette.line, shape)
      .padding(horizontal = Space.md, vertical = Space.xs),
    horizontalArrangement = Arrangement.spacedBy(Space.sm),
    verticalAlignment = Alignment.CenterVertically,
  ) {
    // An opening quotation mark, in Loro's own type.
    LoroText("“", TypeStyle.Heading, Palette.sunDeep, maxLines = 1)
    LoroText(text, TypeStyle.Support, modifier = Modifier.weight(1f))
  }
}

/** The bar you answer with: add a photo, type, or — biggest of all — talk. */
@Composable
private fun HomeComposer(
  state: HomeState,
  onState: (HomeState) -> Unit,
  actions: HomeActions,
  w: Words,
  typing: Boolean,
  onTyping: (Boolean) -> Unit,
  focus: FocusRequester,
) {
  Row(
    modifier = Modifier
      .fillMaxWidth()
      .background(Palette.page)
      .padding(horizontal = Space.md)
      .padding(top = Space.xs, bottom = Space.sm),
    horizontalArrangement = Arrangement.spacedBy(Space.xs),
    verticalAlignment = Alignment.Bottom,
  ) {
    HomeBox(state, onState, actions, w, typing, onTyping, focus, Modifier.weight(1f))
    HomeMainButton(state, actions, w)
  }
}

/** The box: the "+" and the words being typed. It grows up to five lines. */
@Composable
private fun HomeBox(
  state: HomeState,
  onState: (HomeState) -> Unit,
  actions: HomeActions,
  w: Words,
  typing: Boolean,
  onTyping: (Boolean) -> Unit,
  focus: FocusRequester,
  modifier: Modifier = Modifier,
) {
  val shape = RoundedCornerShape(Radius.xl)
  val ring by animateColorAsState(if (typing) Palette.sun else Palette.line, Motion.quick(), label = "ring")
  val ink = Palette.ink
  val label = HomeWording.fieldLabel(w)
  // The box keeps where the cursor is; when the words change from outside (an example was
  // tapped, the text was sent), the cursor goes to the end.
  var field by remember { mutableStateOf(TextFieldValue(state.draft, TextRange(state.draft.length))) }
  val value = if (field.text == state.draft) field else TextFieldValue(state.draft, TextRange(state.draft.length))
  Row(
    modifier = modifier
      .heightIn(min = Sizes.field)
      .elevation(Elevation.card, shape)
      .background(Palette.surface, shape)
      .border(if (typing) 2.dp else 1.dp, ring, shape),
    verticalAlignment = Alignment.Bottom,
  ) {
    LoroIconButton(
      LoroIcon.Add,
      label = HomeWording.attach(w),
      onClick = actions.attach,
      modifier = Modifier.padding(bottom = (Sizes.field - Sizes.tap) / 2),
      look = IconLook.Plain,
    )
    BasicTextField(
      value = value,
      onValueChange = { next ->
        field = next
        if (next.text != state.draft) onState(state.copy(draft = next.text))
      },
      modifier = Modifier
        .weight(1f)
        .padding(vertical = Space.sm + 1.dp)
        .padding(end = Space.md)
        .focusRequester(focus)
        .onFocusChanged { onTyping(it.isFocused) }
        .semantics { contentDescription = label },
      textStyle = TypeStyle.Body.textStyle.copy(color = ink),
      keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
      maxLines = 5,
      cursorBrush = SolidColor(Palette.green),
      decorationBox = { inner ->
        Box(contentAlignment = Alignment.CenterStart) {
          if (value.text.isEmpty()) {
            LoroText(HomeWording.placeholder(w), TypeStyle.Body, Palette.muted.copy(alpha = 0.7f), maxLines = 1)
          }
          inner()
        }
      },
    )
  }
}

/** The round button at the end of the box: the microphone, or the arrow once something is typed. */
@Composable
private fun HomeMainButton(state: HomeState, actions: HomeActions, w: Words) {
  val haptics = rememberHaptics()
  val hasText = state.hasText
  val label = HomeWording.mainButton(hasText, w)
  val fill by animateColorAsState(if (hasText) Palette.forest else Palette.sun, Motion.quick(), label = "main")
  Pressable(
    onClick = {
      if (hasText) {
        haptics.tap()
        actions.send(state.draft)
      } else {
        haptics.mic()
        actions.talk()
      }
    },
    modifier = Modifier.semantics { contentDescription = label },
    amount = 0.92f,
    tapFeel = false,
  ) {
    Box(
      modifier = Modifier
        .size(Sizes.field + 4.dp)
        .elevation(if (hasText) Elevation.card else Elevation.sun, CircleShape)
        .background(fill, CircleShape),
      contentAlignment = Alignment.Center,
    ) {
      AnimatedContent(targetState = hasText, transitionSpec = { Motion.fade() }, label = "main") { sending ->
        LoroGlyph(
          if (sending) LoroIcon.Up else LoroIcon.Mic,
          tint = if (sending) Palette.onForest else Palette.forest,
          size = 24.dp,
        )
      }
    }
  }
}
