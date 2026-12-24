package com.loroai.app.create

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
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.loroai.app.data.DocKind
import com.loroai.app.data.Lang
import com.loroai.app.kit.ButtonKind
import com.loroai.app.kit.ButtonSize
import com.loroai.app.kit.Elevation
import com.loroai.app.kit.IconLook
import com.loroai.app.kit.LocalCompact
import com.loroai.app.kit.LocalReduceMotion
import com.loroai.app.kit.LoroButton
import com.loroai.app.kit.LoroGlyph
import com.loroai.app.kit.LoroIcon
import com.loroai.app.kit.LoroIconButton
import com.loroai.app.kit.LoroMood
import com.loroai.app.kit.LoroText
import com.loroai.app.kit.Mascot
import com.loroai.app.kit.MascotBadge
import com.loroai.app.kit.Motion
import com.loroai.app.kit.Palette
import com.loroai.app.kit.Pressable
import com.loroai.app.kit.Radius
import com.loroai.app.kit.Sizes
import com.loroai.app.kit.Space
import com.loroai.app.kit.TypeStyle
import com.loroai.app.kit.arrives
import com.loroai.app.kit.elevation
import com.loroai.app.kit.rememberHaptics
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin

// The pieces the create screens share: Loro's message, the person's message, chips that wrap,
// a field that grows, the invoice | estimate switch, notes. All built from the design system.
// (native/Sources/LoroCreate/CreateParts.swift)

// MARK: Chips and words that wrap

/** Lays its children out left to right and wraps to the next row, like words in a paragraph. */
@Composable
internal fun Wrap(
  modifier: Modifier = Modifier,
  spacing: Dp = Space.xs,
  lineSpacing: Dp = Space.xxs,
  content: @Composable () -> Unit,
) {
  Layout(content = content, modifier = modifier) { measurables, constraints ->
    val gap = spacing.roundToPx()
    val lineGap = lineSpacing.roundToPx()
    val widthLimit = constraints.maxWidth
    // Something wider than the row (a long name on a chip) gets the whole row and wraps inside.
    val loose = Constraints(minWidth = 0, maxWidth = widthLimit, minHeight = 0, maxHeight = Constraints.Infinity)
    val placeables = measurables.map { it.measure(loose) }
    val xs = IntArray(placeables.size)
    val ys = IntArray(placeables.size)
    var x = 0
    var y = 0
    var rowHeight = 0
    var widest = 0
    for (i in placeables.indices) {
      val p = placeables[i]
      if (x > 0 && x + p.width > widthLimit) {
        x = 0
        y += rowHeight + lineGap
        rowHeight = 0
      }
      xs[i] = x
      ys[i] = y
      x += p.width + gap
      rowHeight = max(rowHeight, p.height)
      widest = max(widest, x - gap)
    }
    val width = max(constraints.minWidth, min(widest, constraints.maxWidth))
    val height = max(constraints.minHeight, min(y + rowHeight, constraints.maxHeight))
    layout(width, height) {
      for (i in placeables.indices) placeables[i].placeRelative(xs[i], ys[i])
    }
  }
}

// MARK: Messages

internal val BubbleShape: RoundedCornerShape get() = RoundedCornerShape(Radius.lg)

/** A message from Loro: his badge, and what he says beside it. */
@Composable
internal fun LoroSays(mood: LoroMood, modifier: Modifier = Modifier, content: @Composable () -> Unit) {
  val compact = LocalCompact.current
  Row(modifier = modifier.fillMaxWidth(), verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(Space.sm)) {
    MascotBadge(mood, diameter = if (compact) 52.dp else 60.dp)
    Column(
      modifier = Modifier
        .weight(1f)
        .elevation(Elevation.card, BubbleShape)
        .background(Palette.surface, BubbleShape)
        .border(1.dp, Palette.line.copy(alpha = 0.7f), BubbleShape)
        .padding(horizontal = Space.md, vertical = Space.sm),
    ) {
      content()
    }
  }
}

/** What the person said or typed, as their own message on the right. */
@Composable
internal fun MyMessage(text: String, modifier: Modifier = Modifier, lines: Int = 8) {
  Row(modifier = modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
    Spacer(Modifier.width(Space.xxl))
    // Ink on the page colour: dark on light, and the other way round at night.
    LoroText(
      text, TypeStyle.Body, Palette.page,
      modifier = Modifier
        .weight(1f, fill = false)
        .background(Palette.ink, BubbleShape)
        .padding(horizontal = Space.md, vertical = Space.sm),
      maxLines = lines,
    )
  }
}

/** Loro on his soft sun circle, the way he stands on the voice screen. */
@Composable
internal fun LoroStage(mood: LoroMood, side: Dp, modifier: Modifier = Modifier) {
  Box(modifier.size(side), contentAlignment = Alignment.Center) {
    Box(Modifier.size(side * 0.8f).background(Palette.sunSoft, CircleShape))
    Mascot(mood, size = side * 0.74f)
  }
}

/** Text that arrives a few words at a time, the way Loro says it. Whole at once when not animated. */
@Composable
internal fun WordsAppearing(text: String, animated: Boolean, modifier: Modifier = Modifier) {
  if (!animated) {
    LoroText(text, TypeStyle.Body, modifier = modifier)
    return
  }
  val words = remember(text) { text.split(" ").filter { it.isNotEmpty() } }
  var shown by remember { mutableStateOf(false) }
  LaunchedEffect(Unit) { shown = true }
  Wrap(modifier = modifier.clearAndSetSemantics { contentDescription = text }, spacing = 4.dp, lineSpacing = 0.dp) {
    words.forEachIndexed { i, word ->
      // Two words to a beat; like the web, the staggering stops after 60 words and the rest arrive together.
      LoroText(word, TypeStyle.Body, modifier = Modifier.arrives(min(i, 60) / 2, shown))
    }
  }
}

/** Three dots taking turns: Loro is working on it. (The same dots as the voice screen.) */
@Composable
internal fun WritingDots(modifier: Modifier = Modifier) {
  val reduce = LocalReduceMotion.current
  var t by remember { mutableDoubleStateOf(0.0) }
  LaunchedEffect(reduce) {
    if (reduce) return@LaunchedEffect
    val start = withFrameNanos { it }
    while (true) {
      withFrameNanos { now -> t = (now - start) / 1_000_000_000.0 }
    }
  }
  Row(modifier = modifier.clearAndSetSemantics {}, horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
    for (i in 0 until 3) {
      Box(
        Modifier
          .size(9.dp)
          .graphicsLayer {
            val p = ((sin(t * 5 - i * 0.9) + 1) / 2).toFloat()
            scaleX = 0.7f + 0.5f * p
            scaleY = 0.7f + 0.5f * p
            alpha = 0.45f + 0.55f * p
          }
          .background(Palette.sunDeep, CircleShape),
      )
    }
  }
}

// MARK: Fields and switches

/**
 * How the keyboard helps: sentences, a name (each word capitalised), exactly what's typed
 * (a link, a username), or an email address.
 */
internal enum class Typing { Sentences, Words, Exact, Email }

/**
 * A field that grows with what's written (a long name, a description, notes). It looks like
 * `LoroField`; the keyboard's action still means "done", it never adds a line.
 */
@Composable
internal fun LongField(
  value: String,
  onValueChange: (String) -> Unit,
  modifier: Modifier = Modifier,
  label: String? = null,
  placeholder: String = "",
  minLines: Int = 1,
  maxLines: Int = 4,
  typing: Typing = Typing.Sentences,
  error: String? = null,
) {
  val source = remember { MutableInteractionSource() }
  val focused by source.collectIsFocusedAsState()
  val focus = LocalFocusManager.current
  val shape = RoundedCornerShape(Radius.md)
  val ring by animateColorAsState(
    when {
      error != null -> Palette.bad
      focused -> Palette.green
      else -> Palette.line
    },
    Motion.quick(), label = "ring",
  )
  val keyboard = when (typing) {
    Typing.Sentences -> KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Done)
    Typing.Words -> KeyboardOptions(capitalization = KeyboardCapitalization.Words, imeAction = ImeAction.Done)
    Typing.Exact -> KeyboardOptions(capitalization = KeyboardCapitalization.None, autoCorrectEnabled = false, imeAction = ImeAction.Done)
    Typing.Email -> KeyboardOptions(capitalization = KeyboardCapitalization.None, autoCorrectEnabled = false, keyboardType = KeyboardType.Email, imeAction = ImeAction.Done)
  }
  val ink = Palette.ink
  val surface = Palette.surface
  val quiet = Palette.muted.copy(alpha = 0.55f)
  val cursor = Palette.green
  val name = label ?: placeholder
  Column(modifier = modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Space.xs)) {
    if (label != null) LoroText(label, TypeStyle.Caption, Palette.muted)
    BasicTextField(
      value = value,
      // A pasted line break becomes a space: the field wraps on its own.
      onValueChange = { onValueChange(it.replace('\n', ' ')) },
      modifier = Modifier
        .fillMaxWidth()
        .semantics { if (name.isNotEmpty()) contentDescription = name },
      textStyle = TypeStyle.Body.textStyle.copy(color = ink),
      keyboardOptions = keyboard,
      keyboardActions = KeyboardActions(onDone = { focus.clearFocus() }),
      singleLine = false,
      minLines = minLines,
      maxLines = maxLines,
      interactionSource = source,
      cursorBrush = SolidColor(cursor),
      decorationBox = { inner ->
        Box(
          modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = Sizes.field)
            .background(surface, shape)
            .border(if (focused || error != null) 2.dp else 1.dp, ring, shape)
            .padding(horizontal = Space.md, vertical = Space.sm),
          contentAlignment = if (minLines > 1) Alignment.TopStart else Alignment.CenterStart,
        ) {
          // The example text is drawn here, not by the system, so it is always quiet grey.
          if (value.isEmpty() && placeholder.isNotEmpty()) {
            LoroText(placeholder, TypeStyle.Body, quiet, maxLines = maxLines)
          }
          inner()
        }
      },
    )
    AnimatedVisibility(visible = error != null, enter = Motion.riseIn(), exit = Motion.riseOut()) {
      Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.xxs)) {
        LoroGlyph(LoroIcon.Error, tint = Palette.bad, size = 16.dp)
        LoroText(error ?: "", TypeStyle.Caption, Palette.bad)
      }
    }
  }
}

/** Factura | Estimado: the same capsule switch as the top of the voice screen. */
@Composable
internal fun KindSwitch(kind: DocKind, lang: Lang, modifier: Modifier = Modifier, pick: (DocKind) -> Unit) {
  val t = CreateText(lang)
  val haptics = rememberHaptics()
  val pill = RoundedCornerShape(Radius.pill)
  Row(
    modifier = modifier.background(Palette.surfaceSoft, pill).padding(horizontal = Space.xxs),
    verticalAlignment = Alignment.CenterVertically,
  ) {
    for (k in DocKind.entries) {
      val on = k == kind
      val fill by animateColorAsState(if (on) Palette.sun else Color.Transparent, Motion.quick(), label = "kind")
      Pressable(
        onClick = {
          if (!on) {
            haptics.select()
            pick(k)
          }
        },
        tapFeel = false,
        role = Role.Tab,
        modifier = Modifier.weight(1f).heightIn(min = Sizes.tap).semantics { selected = on },
      ) {
        Box(
          modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = Sizes.buttonCompact)
            .background(fill, pill)
            .padding(horizontal = Space.xs),
          contentAlignment = Alignment.Center,
        ) {
          LoroText(
            t.kind(k), TypeStyle.Caption, if (on) Palette.forest else Palette.muted,
            maxLines = 1, weight = if (on) FontWeight.Bold else FontWeight.Medium, shrink = true,
          )
        }
      }
    }
  }
}

internal enum class NoteTone { Warn, Bad, Quiet }

/** A short line that needs noticing: a warning to act on, or something that went wrong. */
@Composable
internal fun Note(lines: List<String>, tone: NoteTone = NoteTone.Warn, modifier: Modifier = Modifier) {
  val color = when (tone) {
    NoteTone.Warn -> Palette.warn
    NoteTone.Bad -> Palette.bad
    NoteTone.Quiet -> Palette.muted
  }
  val fill = when (tone) {
    NoteTone.Warn -> Palette.warnSoft
    NoteTone.Bad -> Palette.badSoft
    NoteTone.Quiet -> Palette.surfaceSoft
  }
  val icon = when (tone) {
    NoteTone.Warn -> LoroIcon.Warning
    NoteTone.Bad -> LoroIcon.Error
    NoteTone.Quiet -> LoroIcon.Info
  }
  Row(
    modifier = modifier
      .fillMaxWidth()
      .background(fill, RoundedCornerShape(Radius.md))
      .padding(horizontal = Space.sm, vertical = Space.xs),
    verticalAlignment = Alignment.Top,
    horizontalArrangement = Arrangement.spacedBy(Space.xs),
  ) {
    LoroGlyph(icon, tint = color, size = 16.dp, modifier = Modifier.padding(top = 1.dp))
    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(Space.xxs)) {
      for (line in lines) LoroText(line, TypeStyle.Caption, color)
    }
  }
}

@Composable
internal fun Note(text: String, tone: NoteTone = NoteTone.Warn, modifier: Modifier = Modifier) {
  Note(listOf(text), tone, modifier)
}

/** A question inside a page (the details): bigger than a label, smaller than a title. */
@Composable
internal fun Ask(text: String, modifier: Modifier = Modifier) {
  LoroText(text, TypeStyle.Heading, modifier = modifier.fillMaxWidth().semantics { heading() })
}

/** The close button and whatever sits beside it, at the top of a create screen. */
@Composable
internal fun CreateTop(lang: Lang, close: () -> Unit, trailing: @Composable RowScope.() -> Unit = {}) {
  Row(
    modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp).padding(horizontal = Space.sm),
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.spacedBy(Space.xs),
  ) {
    LoroIconButton(LoroIcon.Close, label = CreateText(lang).close, onClick = close, look = IconLook.Surface)
    trailing()
  }
}

/**
 * One question with Loro reacting at the top and the Next button kept above the keyboard
 * (the iPhone app's `QuestionStep`).
 */
@Composable
internal fun QuestionStep(
  mood: LoroMood,
  title: String,
  next: String,
  canContinue: Boolean,
  onNext: () -> Unit,
  content: @Composable () -> Unit,
) {
  Column(Modifier.fillMaxSize()) {
    Column(
      modifier = Modifier
        .weight(1f)
        .fillMaxWidth()
        .verticalScroll(rememberScrollState())
        .padding(horizontal = Space.screen)
        .padding(top = Space.md, bottom = Space.xl),
      verticalArrangement = Arrangement.spacedBy(Space.lg),
    ) {
      Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(Space.sm)) {
        MascotBadge(mood, diameter = 76.dp)
        LoroText(title, TypeStyle.Title, modifier = Modifier.weight(1f).semantics { heading() })
      }
      content()
    }
    Box(Modifier.fillMaxWidth().background(Palette.page).padding(horizontal = Space.screen, vertical = Space.sm)) {
      LoroButton(next, onClick = onNext, kind = ButtonKind.Primary, size = ButtonSize.Large, enabled = canContinue)
    }
  }
}
