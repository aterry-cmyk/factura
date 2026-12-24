package com.loroai.app.kit

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

// Cards, fields, progress, status pills, rows: the surfaces every screen is made of.

// MARK: Card

enum class CardTone { Surface, Forest, Soft, Sun }

@Composable
fun Card(
  modifier: Modifier = Modifier,
  tone: CardTone = CardTone.Surface,
  padding: Dp = Space.card,
  content: @Composable ColumnScope.() -> Unit,
) {
  val shape = RoundedCornerShape(Radius.lg)
  val fill = when (tone) {
    CardTone.Surface -> Palette.surface
    CardTone.Forest -> Palette.forest
    CardTone.Soft -> Palette.surfaceSoft
    CardTone.Sun -> Palette.sunSoft
  }
  Column(
    modifier = modifier
      .fillMaxWidth()
      .then(if (tone == CardTone.Surface) Modifier.elevation(Elevation.card, shape) else Modifier)
      .background(fill, shape)
      .border(1.dp, if (tone == CardTone.Surface) Palette.line.copy(alpha = 0.7f) else Color.Transparent, shape)
      .padding(padding),
    content = content,
  )
}

// MARK: Field

enum class FieldKind { Text, Email, Phone, Password, NewPassword, Number, Name, Code }

/**
 * A labelled text field. One height, one focus ring, an error line under it when there is one.
 * The keyboard, capitals and autofill follow [kind].
 */
@Composable
fun LoroField(
  label: String,
  value: String,
  onValueChange: (String) -> Unit,
  modifier: Modifier = Modifier,
  placeholder: String = "",
  kind: FieldKind = FieldKind.Text,
  error: String? = null,
  /** More than one line (notes, bank details). */
  lines: Int = 1,
  enabled: Boolean = true,
  focusRequester: FocusRequester? = null,
  /** Something fixed in front of the text: "$", "+1". */
  leading: (@Composable () -> Unit)? = null,
  onSubmit: (() -> Unit)? = null,
) {
  val source = remember { MutableInteractionSource() }
  val focused by source.collectIsFocusedAsState()
  var reveal by rememberSaveable { mutableStateOf(false) }
  val password = kind == FieldKind.Password || kind == FieldKind.NewPassword
  val shape = RoundedCornerShape(Radius.md)
  val ring by animateColorAsState(
    when {
      error != null -> Palette.bad
      focused -> Palette.green
      else -> Palette.line
    },
    Motion.quick(), label = "ring",
  )
  val keyboard = when (kind) {
    FieldKind.Email -> KeyboardOptions(keyboardType = KeyboardType.Email, capitalization = KeyboardCapitalization.None, autoCorrectEnabled = false)
    FieldKind.Phone -> KeyboardOptions(keyboardType = KeyboardType.Phone)
    FieldKind.Password, FieldKind.NewPassword -> KeyboardOptions(keyboardType = KeyboardType.Password, capitalization = KeyboardCapitalization.None, autoCorrectEnabled = false)
    FieldKind.Number -> KeyboardOptions(keyboardType = KeyboardType.Decimal)
    FieldKind.Code -> KeyboardOptions(keyboardType = KeyboardType.NumberPassword)
    FieldKind.Name -> KeyboardOptions(capitalization = KeyboardCapitalization.Words)
    FieldKind.Text -> KeyboardOptions(capitalization = KeyboardCapitalization.Sentences)
  }.copy(imeAction = if (lines > 1) ImeAction.Default else if (onSubmit != null) ImeAction.Done else ImeAction.Next)
  val fill = when (kind) {
    FieldKind.Email -> ContentType.EmailAddress
    FieldKind.Phone -> ContentType.PhoneNumber
    FieldKind.Password -> ContentType.Password
    FieldKind.NewPassword -> ContentType.NewPassword
    FieldKind.Name -> ContentType.PersonFullName
    FieldKind.Code -> ContentType.SmsOtpCode
    else -> null
  }
  val ink = Palette.ink
  Column(modifier = modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Space.xs)) {
    if (label.isNotEmpty()) LoroText(label, TypeStyle.Caption, Palette.muted)
    Row(
      modifier = Modifier
        .fillMaxWidth()
        .heightIn(min = Sizes.field)
        .background(Palette.surface, shape)
        .border(if (focused || error != null) 2.dp else 1.dp, ring, shape)
        .padding(start = Space.md, end = if (password) Space.xxs else Space.md),
      verticalAlignment = if (lines > 1) Alignment.Top else Alignment.CenterVertically,
    ) {
      if (leading != null) {
        leading()
        Spacer(Modifier.width(Space.xs))
      }
      BasicTextField(
        value = value,
        onValueChange = onValueChange,
        modifier = Modifier
          .weight(1f)
          .padding(vertical = if (lines > 1) Space.sm else 0.dp)
          .then(if (focusRequester != null) Modifier.focusRequester(focusRequester) else Modifier)
          .semantics {
            if (label.isNotEmpty()) contentDescription = label
            if (fill != null) contentType = fill
          },
        enabled = enabled,
        textStyle = TypeStyle.Body.textStyle.copy(color = ink),
        keyboardOptions = keyboard,
        keyboardActions = KeyboardActions(onDone = { onSubmit?.invoke() }),
        singleLine = lines == 1,
        minLines = lines,
        maxLines = if (lines == 1) 1 else lines + 4,
        visualTransformation = if (password && !reveal) PasswordVisualTransformation() else VisualTransformation.None,
        interactionSource = source,
        cursorBrush = SolidColor(Palette.green),
        decorationBox = { inner ->
          Box(contentAlignment = if (lines > 1) Alignment.TopStart else Alignment.CenterStart) {
            // The example text is drawn here, not by the system, so it is always quiet grey.
            if (value.isEmpty() && placeholder.isNotEmpty()) {
              LoroText(placeholder, TypeStyle.Body, Palette.muted.copy(alpha = 0.55f), maxLines = lines)
            }
            inner()
          }
        },
      )
      if (password) {
        LoroIconButton(
          if (reveal) LoroIcon.EyeOff else LoroIcon.Eye,
          label = if (reveal) "Ocultar" else "Mostrar",
          onClick = { reveal = !reveal },
          look = IconLook.Plain,
        )
      }
    }
    AnimatedVisibility(visible = error != null, enter = Motion.riseIn(), exit = Motion.riseOut()) {
      Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.xxs)) {
        LoroGlyph(LoroIcon.Error, tint = Palette.bad, size = 16.dp)
        LoroText(error ?: "", TypeStyle.Caption, Palette.bad)
      }
    }
  }
}

// MARK: Progress

/** The bar at the top of a set of questions. It fills with a spring, never jumps. */
@Composable
fun StepProgress(step: Int, of: Int, modifier: Modifier = Modifier) {
  val share by animateFloatAsState((step.toFloat() / maxOf(of, 1)).coerceIn(0.03f, 1f), Motion.move(), label = "progress")
  val shape = RoundedCornerShape(Radius.pill)
  Box(
    modifier = modifier
      .fillMaxWidth()
      .height(8.dp)
      .background(Palette.line, shape)
      .semantics { contentDescription = "Paso $step de $of" },
  ) {
    Box(Modifier.fillMaxWidth(share).fillMaxHeight().background(Palette.sun, shape))
  }
}

// MARK: Status pill

enum class PillTone { Neutral, Good, Wait, Bad }

@Composable
fun StatusPill(text: String, tone: PillTone = PillTone.Neutral, modifier: Modifier = Modifier) {
  val fg = when (tone) {
    PillTone.Neutral -> Palette.muted
    PillTone.Good -> Palette.green
    PillTone.Wait -> Palette.warn
    PillTone.Bad -> Palette.bad
  }
  val bg = when (tone) {
    PillTone.Neutral -> Palette.surfaceSoft
    PillTone.Good -> Palette.greenSoft
    PillTone.Wait -> Palette.warnSoft
    PillTone.Bad -> Palette.badSoft
  }
  Box(modifier.background(bg, RoundedCornerShape(Radius.pill)).padding(horizontal = 10.dp, vertical = Space.xxs)) {
    LoroText(text, TypeStyle.Caption, fg, maxLines = 1, weight = FontWeight.SemiBold)
  }
}

// MARK: Screen scaffolding

/**
 * True on a short screen (a small phone, or any phone with the keyboard up): screens tighten
 * their biggest pieces instead of pushing things off the bottom. Read it inside a [Screen].
 */
val LocalCompact = compositionLocalOf { false }

/**
 * The page behind every screen: the page colour edge to edge, the content kept clear of the
 * status bar, the navigation bar and the keyboard, and held to a readable column on wide screens.
 * The root of every screen.
 */
@Composable
fun Screen(modifier: Modifier = Modifier, content: @Composable BoxScope.() -> Unit) {
  Box(modifier.fillMaxSize().background(Palette.page)) {
    BoxWithConstraints(
      modifier = Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.safeDrawing),
      contentAlignment = Alignment.TopCenter,
    ) {
      val compact = maxHeight < 620.dp
      CompositionLocalProvider(LocalCompact provides compact) {
        Box(Modifier.widthIn(max = Sizes.column).fillMaxSize(), content = content)
      }
    }
  }
}

/** A small heading over a group of rows. */
@Composable
fun SectionLabel(text: String, modifier: Modifier = Modifier) {
  LoroText(
    text, TypeStyle.Caption, Palette.muted,
    modifier = modifier.fillMaxWidth().padding(horizontal = Space.xxs).semantics { heading() },
    weight = FontWeight.SemiBold,
  )
}

/** A big choice in a list of choices: a language, a plan, a yes or no. */
@Composable
fun ChoiceRow(
  title: String,
  on: Boolean,
  onClick: () -> Unit,
  modifier: Modifier = Modifier,
  detail: String? = null,
  leading: (@Composable () -> Unit)? = null,
) {
  val haptics = rememberHaptics()
  val shape = RoundedCornerShape(Radius.lg)
  val fill by animateColorAsState(if (on) Palette.sunSoft else Palette.surface, Motion.quick(), label = "choice")
  Pressable(
    onClick = {
      haptics.select()
      onClick()
    },
    amount = 0.98f,
    tapFeel = false,
    modifier = modifier.fillMaxWidth().semantics { selected = on },
  ) {
    Row(
      modifier = Modifier
        .fillMaxWidth()
        .heightIn(min = 60.dp)
        .background(fill, shape)
        .border(if (on) 2.dp else 1.dp, if (on) Palette.sun else Palette.line, shape)
        .padding(horizontal = Space.md, vertical = Space.xs),
      verticalAlignment = Alignment.CenterVertically,
      horizontalArrangement = Arrangement.spacedBy(Space.sm),
    ) {
      if (leading != null) leading()
      Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
        LoroText(title, TypeStyle.BodyStrong)
        if (detail != null) LoroText(detail, TypeStyle.Support, Palette.muted)
      }
      LoroGlyph(if (on) LoroIcon.CheckCircle else LoroIcon.Circle, tint = if (on) Palette.green else Palette.line, size = 24.dp)
    }
  }
}

/** A hairline between rows. */
@Composable
fun Hairline(modifier: Modifier = Modifier) {
  Box(modifier.fillMaxWidth().height(1.dp).background(Palette.line))
}

/** The ring that turns while something loads, in Loro's colour. */
@Composable
fun LoroSpinner(modifier: Modifier = Modifier, size: Dp = 28.dp) {
  androidx.compose.material3.CircularProgressIndicator(modifier = modifier.size(size), color = Palette.sunDeep, strokeWidth = 3.dp)
}
