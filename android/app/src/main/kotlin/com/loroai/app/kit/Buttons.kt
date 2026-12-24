package com.loroai.app.kit

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

// Every button in Loro. Four kinds, three sizes, one pressed feel.

enum class ButtonKind {
  /** The one main action on a screen: golden yellow. */
  Primary,
  /** A second strong action: forest green. */
  Strong,
  /** Everything else: a quiet outlined surface. */
  Quiet,
  /** Destructive, quiet until pressed. */
  Danger,
}

enum class ButtonSize(val height: Dp, val padding: Dp, val text: TypeStyle, val radius: Dp) {
  Large(Sizes.buttonLarge, Space.xl, TypeStyle.BodyStrong, Radius.lg),
  Regular(Sizes.button, Space.lg, TypeStyle.BodyStrong, Radius.lg),
  Compact(Sizes.buttonCompact, Space.md, TypeStyle.Caption, Radius.pill),
}

/**
 * Loro's button. The yellow one sits on a darker edge and sinks into it when pressed.
 * One [ButtonKind.Primary] per screen. [busy] keeps its colour (it's working, not unavailable)
 * but can't be pressed twice.
 */
@Composable
fun LoroButton(
  title: String,
  onClick: () -> Unit,
  modifier: Modifier = Modifier,
  kind: ButtonKind = ButtonKind.Primary,
  size: ButtonSize = ButtonSize.Large,
  fill: Boolean = true,
  busy: Boolean = false,
  enabled: Boolean = true,
  icon: ImageVector? = null,
) {
  val haptics = rememberHaptics()
  val source = remember { MutableInteractionSource() }
  val pressed by source.collectIsPressedAsState()
  val lip = if (kind == ButtonKind.Primary && size != ButtonSize.Compact) 4.dp else 0.dp
  val down by animateDpAsState(if (pressed) lip else 0.dp, Motion.press(), label = "down")
  val scale by animateFloatAsState(if (pressed && lip == 0.dp) 0.97f else 1f, Motion.press(), label = "scale")
  val shape = RoundedCornerShape(size.radius)
  val background = when (kind) {
    ButtonKind.Primary -> if (enabled) Palette.sun else Palette.sunSoft
    // Ink: forest green on a light page, near-white on a dark one, so it never melts into its card.
    ButtonKind.Strong -> Palette.ink
    ButtonKind.Quiet, ButtonKind.Danger -> Palette.surface
  }
  val foreground = when (kind) {
    ButtonKind.Primary -> if (enabled) Palette.forest else Palette.muted
    ButtonKind.Strong -> Palette.page
    ButtonKind.Quiet -> Palette.ink
    ButtonKind.Danger -> Palette.bad
  }
  val border = when (kind) {
    ButtonKind.Quiet, ButtonKind.Danger -> Palette.line
    else -> Color.Transparent
  }
  val wide = if (fill) Modifier.fillMaxWidth() else Modifier
  Box(
    modifier = modifier
      .then(wide)
      // A compact button still gets a full-size place to tap.
      .heightIn(min = Sizes.tap)
      .alpha(if (enabled || kind == ButtonKind.Primary) 1f else 0.5f)
      .clickable(interactionSource = source, indication = null, enabled = enabled && !busy, role = Role.Button) {
        haptics.tap()
        onClick()
      },
    contentAlignment = Alignment.Center,
  ) {
    Box(
      modifier = wide
        .padding(bottom = lip)
        .graphicsLayer {
          scaleX = scale
          scaleY = scale
        },
    ) {
      // The edge the yellow button rests on.
      if (lip > 0.dp) {
        Box(Modifier.matchParentSize().offset(y = lip).background(if (enabled) Palette.sunDeep else Color.Transparent, shape))
      }
      Row(
        modifier = wide
          .offset(y = down)
          .heightIn(min = size.height)
          .background(background, shape)
          .border(1.dp, border, shape)
          .padding(horizontal = size.padding),
        horizontalArrangement = Arrangement.Center,
        verticalAlignment = Alignment.CenterVertically,
      ) {
        if (busy) {
          CircularProgressIndicator(modifier = Modifier.size(16.dp), color = foreground, strokeWidth = 2.dp)
          Spacer(Modifier.width(Space.xs))
        } else if (icon != null) {
          LoroGlyph(icon, tint = foreground, size = if (size == ButtonSize.Compact) 16.dp else 20.dp)
          Spacer(Modifier.width(Space.xs))
        }
        LoroText(title, size.text, foreground, maxLines = 1, weight = FontWeight.SemiBold, shrink = fill)
      }
    }
  }
}

enum class IconLook { Plain, Surface, Sun, Forest }

/** A round button that holds one icon: back, close, send, the microphone. */
@Composable
fun LoroIconButton(
  icon: ImageVector,
  label: String,
  onClick: () -> Unit,
  modifier: Modifier = Modifier,
  look: IconLook = IconLook.Surface,
  diameter: Dp = 44.dp,
  enabled: Boolean = true,
) {
  val fill = when (look) {
    IconLook.Plain -> Color.Transparent
    IconLook.Surface -> Palette.surface
    IconLook.Sun -> Palette.sun
    IconLook.Forest -> Palette.forest
  }
  val tint = when (look) {
    IconLook.Forest -> Palette.onForest
    IconLook.Sun -> Palette.forest
    else -> Palette.ink
  }
  val line = if (look == IconLook.Surface) Palette.line else Color.Transparent
  Pressable(
    onClick = onClick,
    enabled = enabled,
    modifier = modifier
      .defaultMinSize(minWidth = Sizes.tap, minHeight = Sizes.tap)
      .alpha(if (enabled) 1f else 0.4f)
      .semantics { contentDescription = label },
  ) {
    Box(
      modifier = Modifier.size(diameter).background(fill, CircleShape).border(1.dp, line, CircleShape),
      contentAlignment = Alignment.Center,
    ) {
      LoroGlyph(icon, tint = tint, size = diameter * 0.46f)
    }
  }
}

/**
 * The plain pressed feel, for anything tappable that isn't a [LoroButton]: rows, cards, chips.
 * Its content is centred in the space it's given.
 */
@Composable
fun Pressable(
  onClick: () -> Unit,
  modifier: Modifier = Modifier,
  enabled: Boolean = true,
  amount: Float = 0.96f,
  /** False for a choice (chips, tabs): the caller gives its own "select" feel. */
  tapFeel: Boolean = true,
  role: Role = Role.Button,
  alignment: Alignment = Alignment.Center,
  content: @Composable () -> Unit,
) {
  val haptics = rememberHaptics()
  val source = remember { MutableInteractionSource() }
  val pressed by source.collectIsPressedAsState()
  val scale by animateFloatAsState(if (pressed) amount else 1f, Motion.press(), label = "press")
  Box(
    modifier = modifier
      .graphicsLayer {
        scaleX = scale
        scaleY = scale
      }
      .clickable(interactionSource = source, indication = null, enabled = enabled, role = role) {
        if (tapFeel) haptics.tap()
        onClick()
      },
    contentAlignment = alignment,
  ) {
    content()
  }
}

/** A small rounded choice: a filter, a suggestion, a language. */
@Composable
fun Chip(title: String, onClick: () -> Unit, modifier: Modifier = Modifier, on: Boolean = false, enabled: Boolean = true) {
  val haptics = rememberHaptics()
  val fill by animateColorAsState(if (on) Palette.sun else Palette.surface, Motion.quick(), label = "chip")
  val shape = RoundedCornerShape(Radius.pill)
  Pressable(
    onClick = {
      haptics.select()
      onClick()
    },
    enabled = enabled,
    tapFeel = false,
    modifier = modifier.heightIn(min = Sizes.tap).semantics { selected = on },
  ) {
    Box(
      modifier = Modifier
        .heightIn(min = Sizes.buttonCompact)
        .background(fill, shape)
        .border(1.dp, if (on) Color.Transparent else Palette.line, shape)
        .padding(horizontal = Space.md),
      contentAlignment = Alignment.Center,
    ) {
      LoroText(title, TypeStyle.Caption, if (on) Palette.forest else Palette.ink, maxLines = 1, weight = if (on) FontWeight.Bold else FontWeight.Medium)
    }
  }
}
