package com.loroai.app.docs

import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.loroai.app.kit.*

// Small pieces the documents screens share: the search field, the two-way switch, rows in a
// group, the "nothing here" and "it failed" pages. All made from the design system's tokens;
// nothing here has a look of its own. (The top of a pushed screen is the kit's `BackBar`.)

// MARK: Search

/** A search box in the same shape as `LoroField`, without a label over it. */
@Composable
internal fun SearchField(value: String, onValueChange: (String) -> Unit, placeholder: String, clearLabel: String, modifier: Modifier = Modifier) {
  val source = remember { MutableInteractionSource() }
  val focused by source.collectIsFocusedAsState()
  val ring by animateColorAsState(if (focused) Palette.green else Palette.line, Motion.quick(), label = "search")
  val shape = RoundedCornerShape(Radius.md)
  val ink = Palette.ink
  Row(
    modifier = modifier
      .fillMaxWidth()
      .heightIn(min = Sizes.field)
      .background(Palette.surface, shape)
      .border(if (focused) 2.dp else 1.dp, ring, shape)
      .padding(start = Space.md, end = if (value.isEmpty()) Space.md else Space.xxs),
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.spacedBy(Space.xs),
  ) {
    LoroGlyph(LoroIcon.Search, tint = Palette.muted, size = 18.dp)
    BasicTextField(
      value = value,
      onValueChange = onValueChange,
      modifier = Modifier.weight(1f),
      textStyle = TypeStyle.Body.textStyle.copy(color = ink),
      keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search, autoCorrectEnabled = false),
      singleLine = true,
      interactionSource = source,
      cursorBrush = SolidColor(Palette.green),
      decorationBox = { inner ->
        Box(contentAlignment = Alignment.CenterStart) {
          if (value.isEmpty()) LoroText(placeholder, TypeStyle.Body, Palette.muted.copy(alpha = 0.8f), maxLines = 1)
          inner()
        }
      },
    )
    if (value.isNotEmpty()) {
      LoroIconButton(LoroIcon.Close, label = clearLabel, onClick = { onValueChange("") }, look = IconLook.Plain, diameter = 36.dp)
    }
  }
}

// MARK: A two-way switch

/**
 * Equal segments in a soft track, the chosen one yellow (the same shape as the kind switch on the
 * voice screen). `fitted`: segments only as wide as their words (a small choice inside a row)
 * instead of filling the width.
 */
@Composable
internal fun <T> SegmentSwitch(
  options: List<Pair<T, String>>,
  selection: T,
  onSelect: (T) -> Unit,
  modifier: Modifier = Modifier,
  fitted: Boolean = false,
  enabled: Boolean = true,
) {
  val haptics = rememberHaptics()
  val track = RoundedCornerShape(Radius.pill)
  Row(
    modifier = modifier
      .then(if (fitted) Modifier else Modifier.fillMaxWidth())
      .background(Palette.surfaceSoft, track)
      .padding(horizontal = Space.xxs),
    verticalAlignment = Alignment.CenterVertically,
  ) {
    for (option in options) {
      val on = option.first == selection
      val fill by animateColorAsState(if (on) Palette.sun else Color.Transparent, Motion.quick(), label = "segment")
      Pressable(
        onClick = {
          if (!on) {
            haptics.select()
            onSelect(option.first)
          }
        },
        enabled = enabled,
        tapFeel = false,
        role = Role.Tab,
        modifier = (if (fitted) Modifier else Modifier.weight(1f)).heightIn(min = Sizes.tap).semantics { selected = on },
      ) {
        Box(
          modifier = (if (fitted) Modifier else Modifier.fillMaxWidth())
            .heightIn(min = Sizes.buttonCompact)
            .background(fill, track)
            .padding(horizontal = if (fitted) Space.sm else Space.xs),
          contentAlignment = Alignment.Center,
        ) {
          LoroText(
            option.second, TypeStyle.Caption, if (on) Palette.forest else Palette.muted,
            maxLines = 1, weight = if (on) FontWeight.Bold else FontWeight.Medium,
          )
        }
      }
    }
  }
}

// MARK: Rows in a group

/** A run of rows on one surface, with a hairline between them. */
@Composable
internal fun <T> RowGroup(items: List<T>, modifier: Modifier = Modifier, row: @Composable (T) -> Unit) {
  val shape = RoundedCornerShape(Radius.lg)
  val line = Palette.line.copy(alpha = 0.7f)
  Column(
    modifier = modifier
      .fillMaxWidth()
      .elevation(Elevation.card, shape)
      .clip(shape)
      .background(Palette.surface)
      .border(1.dp, line, shape),
  ) {
    items.forEachIndexed { index, item ->
      if (index > 0) {
        Box(Modifier.fillMaxWidth().padding(start = Space.md).height(1.dp).background(line))
      }
      row(item)
    }
  }
}

internal enum class TileTint { Sun, Green, Neutral, Bad }

/** An icon in a soft rounded square, the way every settings row starts. */
@Composable
internal fun IconTile(icon: ImageVector, tint: TileTint = TileTint.Neutral, modifier: Modifier = Modifier) {
  val fg = when (tint) {
    TileTint.Sun -> Palette.warn
    TileTint.Green -> Palette.green
    TileTint.Neutral -> Palette.muted
    TileTint.Bad -> Palette.bad
  }
  val bg = when (tint) {
    TileTint.Sun -> Palette.sunSoft
    TileTint.Green -> Palette.greenSoft
    TileTint.Neutral -> Palette.surfaceSoft
    TileTint.Bad -> Palette.badSoft
  }
  Box(
    modifier = modifier.size(36.dp).background(bg, RoundedCornerShape(Radius.sm)).clearAndSetSemantics {},
    contentAlignment = Alignment.Center,
  ) {
    LoroGlyph(icon, tint = fg, size = 20.dp)
  }
}

/** One tappable row: an icon tile, a title, a line under it, and something at the end. */
@Composable
internal fun NavRow(
  icon: ImageVector,
  title: String,
  onClick: () -> Unit,
  modifier: Modifier = Modifier,
  tint: TileTint = TileTint.Neutral,
  detail: String = "",
  titleColor: Color = Palette.ink,
  detailColor: Color = Palette.muted,
  busy: Boolean = false,
  chevron: Boolean = true,
  enabled: Boolean = true,
  end: (@Composable () -> Unit)? = null,
) {
  Pressable(
    onClick = onClick,
    modifier = modifier.fillMaxWidth(),
    enabled = enabled && !busy,
    amount = 0.98f,
    alignment = Alignment.CenterStart,
  ) {
    Row(
      modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = Space.md, vertical = Space.xs),
      verticalAlignment = Alignment.CenterVertically,
      horizontalArrangement = Arrangement.spacedBy(Space.sm),
    ) {
      IconTile(icon, tint)
      Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
        LoroText(title, TypeStyle.BodyStrong, titleColor, maxLines = 1, shrink = true)
        if (detail.isNotEmpty()) LoroText(detail, TypeStyle.Caption, detailColor, maxLines = 2)
      }
      if (end != null) end()
      if (busy) {
        LoroSpinner(size = 18.dp)
      } else if (chevron) {
        LoroGlyph(LoroIcon.ChevronRight, tint = Palette.muted.copy(alpha = 0.7f), size = 18.dp)
      }
    }
  }
}

// MARK: Initials

/** A round badge with someone's initials. */
@Composable
internal fun InitialsBadge(name: String, diameter: Dp = Sizes.tap, sun: Boolean = false, modifier: Modifier = Modifier) {
  Box(
    modifier = modifier.size(diameter).background(if (sun) Palette.sun else Palette.sunSoft, CircleShape).clearAndSetSemantics {},
    contentAlignment = Alignment.Center,
  ) {
    LoroText(
      DocsLogic.initials(name),
      if (diameter >= 52.dp) TypeStyle.Heading else TypeStyle.BodyStrong,
      if (sun) Palette.forest else Palette.ink,
      maxLines = 1,
    )
  }
}

// MARK: Whole-page states

/**
 * Loro, one sentence, and at most one thing to do: for an empty list or a failed load.
 * `small`: a smaller Loro and less air, for a note under a search box or a row of filters.
 */
@Composable
internal fun LoroNote(
  mood: LoroMood,
  text: String,
  modifier: Modifier = Modifier,
  detail: String = "",
  actionTitle: String? = null,
  actionKind: ButtonKind = ButtonKind.Quiet,
  small: Boolean = false,
  onAction: () -> Unit = {},
) {
  val compact = LocalCompact.current
  val size = if (small) (if (compact) 72.dp else 96.dp) else (if (compact) 96.dp else 128.dp)
  val air = if (small) (if (compact) Space.xs else Space.md) else (if (compact) Space.md else Space.xxl)
  Column(
    modifier = modifier.fillMaxWidth().padding(horizontal = Space.md, vertical = air),
    horizontalAlignment = Alignment.CenterHorizontally,
    verticalArrangement = Arrangement.spacedBy(if (small) Space.sm else Space.md),
  ) {
    Mascot(mood, size = size)
    Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(Space.xxs)) {
      LoroText(text, TypeStyle.BodyStrong, align = TextAlign.Center)
      if (detail.isNotEmpty()) LoroText(detail, TypeStyle.Support, Palette.muted, align = TextAlign.Center)
    }
    if (actionTitle != null) {
      LoroButton(actionTitle, onClick = onAction, kind = actionKind, size = ButtonSize.Regular, fill = false)
    }
  }
}

/** The page's shape while it loads: never blank. */
@Composable
internal fun LoadingNote(text: String, modifier: Modifier = Modifier) {
  Column(
    modifier = modifier.fillMaxWidth().padding(vertical = Space.xxl),
    horizontalAlignment = Alignment.CenterHorizontally,
    verticalArrangement = Arrangement.spacedBy(Space.sm),
  ) {
    LoroSpinner()
    LoroText(text, TypeStyle.Support, Palette.muted, align = TextAlign.Center)
  }
}

internal enum class NoticeKind { Ok, Warn, Bad }

/** A sentence about what just happened, above the main button: sent, copied, or why not. */
@Composable
internal fun NoticeLine(kind: NoticeKind, text: String, modifier: Modifier = Modifier) {
  val fg = when (kind) {
    NoticeKind.Ok -> Palette.green
    NoticeKind.Warn -> Palette.warn
    NoticeKind.Bad -> Palette.bad
  }
  val bg = when (kind) {
    NoticeKind.Ok -> Palette.greenSoft
    NoticeKind.Warn -> Palette.warnSoft
    NoticeKind.Bad -> Palette.badSoft
  }
  Row(
    modifier = modifier
      .fillMaxWidth()
      .background(bg, RoundedCornerShape(Radius.sm))
      .padding(horizontal = Space.sm, vertical = Space.xs)
      .semantics(mergeDescendants = true) {},
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.spacedBy(Space.xs),
  ) {
    LoroGlyph(if (kind == NoticeKind.Ok) LoroIcon.CheckCircle else LoroIcon.Error, tint = fg, size = 16.dp)
    LoroText(text, TypeStyle.Caption, fg, modifier = Modifier.weight(1f))
  }
}

/** A question before something that can't be taken back: the system's own dialog, in Loro's colours. */
@Composable
internal fun ConfirmDialog(title: String, message: String, confirm: String, cancel: String, onConfirm: () -> Unit, onDismiss: () -> Unit) {
  AlertDialog(
    onDismissRequest = onDismiss,
    confirmButton = {
      LoroButton(confirm, onClick = onConfirm, kind = ButtonKind.Danger, size = ButtonSize.Compact, fill = false)
    },
    dismissButton = {
      LoroButton(cancel, onClick = onDismiss, kind = ButtonKind.Quiet, size = ButtonSize.Compact, fill = false)
    },
    title = { LoroText(title, TypeStyle.Heading) },
    text = { LoroText(message, TypeStyle.Support, Palette.muted) },
    containerColor = Palette.surface,
  )
}

// MARK: Layout

/**
 * Lays its children out in rows, wrapping to the next row when one is full (chips, small buttons).
 * `centered` centres each row; `lineSpacing` is the space between rows when it isn't the same as
 * between children (chips already carry air).
 */
@Composable
internal fun Flow(
  modifier: Modifier = Modifier,
  spacing: Dp = Space.xs,
  lineSpacing: Dp = spacing,
  centered: Boolean = false,
  content: @Composable () -> Unit,
) {
  Layout(content = content, modifier = modifier) { measurables, constraints ->
    val gap = spacing.roundToPx()
    val lineGap = lineSpacing.roundToPx()
    val loose = constraints.copy(minWidth = 0, minHeight = 0)
    val placeables = measurables.map { it.measure(loose) }
    val limit = constraints.maxWidth
    val xs = IntArray(placeables.size)
    val ys = IntArray(placeables.size)
    val rowOf = IntArray(placeables.size)
    val rowWidths = ArrayList<Int>()
    var x = 0
    var y = 0
    var rowHeight = 0
    var widest = 0
    placeables.forEachIndexed { i, p ->
      if (x > 0 && x + p.width > limit) {
        rowWidths.add(x - gap)
        x = 0
        y += rowHeight + lineGap
        rowHeight = 0
      }
      xs[i] = x
      ys[i] = y
      rowOf[i] = rowWidths.size
      x += p.width + gap
      rowHeight = maxOf(rowHeight, p.height)
      widest = maxOf(widest, x - gap)
    }
    if (placeables.isNotEmpty()) rowWidths.add(x - gap)
    val width = if (constraints.hasBoundedWidth) constraints.maxWidth else maxOf(widest, constraints.minWidth)
    val height = maxOf(y + rowHeight, constraints.minHeight)
    layout(width, height) {
      placeables.forEachIndexed { i, p ->
        val shift = if (centered) maxOf(0, (width - rowWidths[rowOf[i]]) / 2) else 0
        p.placeRelative(xs[i] + shift, ys[i])
      }
    }
  }
}

/**
 * Two things on one line, the first at the start and the second at the end; when they don't fit
 * side by side, the second goes under the first (still at the end) rather than being squeezed.
 * For a label and a big amount.
 */
@Composable
internal fun SplitRow(modifier: Modifier = Modifier, gap: Dp = Space.sm, content: @Composable () -> Unit) {
  Layout(content = content, modifier = modifier) { measurables, constraints ->
    val loose = constraints.copy(minWidth = 0, minHeight = 0)
    val placeables = measurables.map { it.measure(loose) }
    val first = placeables.getOrNull(0)
    val second = placeables.getOrNull(1)
    val w1 = first?.width ?: 0
    val h1 = first?.height ?: 0
    val w2 = second?.width ?: 0
    val h2 = second?.height ?: 0
    val natural = w1 + w2 + gap.roundToPx()
    val width = if (constraints.hasBoundedWidth) constraints.maxWidth else maxOf(natural, constraints.minWidth)
    val sideBySide = natural <= width
    val height = maxOf(if (sideBySide) maxOf(h1, h2) else h1 + h2, constraints.minHeight)
    layout(width, height) {
      if (sideBySide) {
        // Both sit on the line's floor, so a small label lines up with a big number.
        first?.placeRelative(0, maxOf(h1, h2) - h1)
        second?.placeRelative(width - w2, maxOf(h1, h2) - h2)
      } else {
        first?.placeRelative(0, 0)
        second?.placeRelative(maxOf(0, width - w2), h1)
      }
    }
  }
}
