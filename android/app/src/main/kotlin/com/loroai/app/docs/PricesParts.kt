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
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.loroai.app.data.*
import com.loroai.app.kit.*

// The pieces of "Mis precios": the box where he tells Loro his prices, a line of the list, the
// same line open for editing, a common job with its price to fill in. All made from the design
// system's tokens and components.

// MARK: A small price field

/** "$" and a number, for a row that already says what the price is for. */
@Composable
internal fun PriceBox(value: String, onValueChange: (String) -> Unit, label: String, bad: Boolean = false, modifier: Modifier = Modifier) {
  val source = remember { MutableInteractionSource() }
  val focused by source.collectIsFocusedAsState()
  val ring by animateColorAsState(if (bad) Palette.bad else if (focused) Palette.green else Palette.line, Motion.quick(), label = "price")
  val shape = RoundedCornerShape(Radius.md)
  val ink = Palette.ink
  Row(
    modifier = modifier
      // Wide enough for "$ 12500.00" at the body size; a control's own width, like a button's height.
      .width(112.dp)
      .heightIn(min = Sizes.tap)
      .background(Palette.surface, shape)
      .border(if (focused || bad) 2.dp else 1.dp, ring, shape)
      .padding(horizontal = Space.sm),
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.spacedBy(Space.xxs),
  ) {
    LoroText("\$", TypeStyle.BodyStrong, Palette.muted)
    BasicTextField(
      value = value,
      onValueChange = { onValueChange(PricesLogic.cleanPrice(it)) },
      modifier = Modifier.weight(1f).semantics { contentDescription = label },
      textStyle = TypeStyle.BodyStrong.textStyle.copy(color = ink, textAlign = TextAlign.End),
      keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal, imeAction = ImeAction.Done),
      singleLine = true,
      interactionSource = source,
      cursorBrush = SolidColor(Palette.green),
      decorationBox = { inner ->
        Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.CenterEnd) {
          // The example is drawn here, not by the system, so it is always quiet grey and never
          // reads as a price someone typed.
          if (value.isEmpty()) LoroText("0.00", TypeStyle.Body, Palette.muted.copy(alpha = 0.45f), maxLines = 1)
          inner()
        }
      },
    )
  }
}

// MARK: Telling Loro

/**
 * "Dile a Loro tus precios": a box to type or dictate into (the keyboard's own microphone), and
 * Leer. Loro sits beside the title, listening; he thinks while it's being read.
 * `badge`: Loro beside the title. Off when he is already on the page (the empty list).
 */
@Composable
internal fun TellLoroBox(
  w: Words,
  text: String,
  onTextChange: (String) -> Unit,
  reading: Boolean,
  canRead: Boolean,
  error: String?,
  onRead: () -> Unit,
  modifier: Modifier = Modifier,
  badge: Boolean = true,
) {
  val compact = LocalCompact.current
  val focus = remember { FocusRequester() }
  val focusManager = LocalFocusManager.current
  val source = remember { MutableInteractionSource() }
  val focused by source.collectIsFocusedAsState()
  val ring by animateColorAsState(if (focused) Palette.green else Palette.line, Motion.quick(), label = "tell")
  val shape = RoundedCornerShape(Radius.md)
  val ink = Palette.ink
  val boxLabel = w("Tus precios, en tus palabras", "Your prices, in your words")
  Card(modifier = modifier, tone = CardTone.Soft) {
    Column(verticalArrangement = Arrangement.spacedBy(Space.sm)) {
      Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.sm)) {
        if (badge) {
          MascotBadge(
            if (reading) LoroMood.Thinking else if (error != null) LoroMood.Sorry else LoroMood.Attentive,
            diameter = if (compact) 44.dp else 52.dp,
          )
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
          LoroText(
            w("Dile a Loro tus precios", "Tell Loro your prices"), TypeStyle.Heading,
            modifier = Modifier.semantics { heading() }, maxLines = 1, shrink = true,
          )
          // A short screen keeps the room for the list.
          if (!compact) {
            LoroText(w("Escríbelos, o díctalos con el micrófono del teclado.", "Type them, or dictate with the keyboard's microphone."), TypeStyle.Caption, Palette.muted)
          }
        }
      }
      Box(
        modifier = Modifier
          .fillMaxWidth()
          .heightIn(min = Sizes.field)
          .background(Palette.surface, shape)
          .border(if (focused) 2.dp else 1.dp, ring, shape)
          .padding(horizontal = Space.md, vertical = Space.sm),
      ) {
        BasicTextField(
          value = text,
          onValueChange = onTextChange,
          modifier = Modifier.fillMaxWidth().focusRequester(focus).semantics { contentDescription = boxLabel },
          enabled = !reading,
          textStyle = TypeStyle.Body.textStyle.copy(color = ink),
          keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
          maxLines = 6,
          interactionSource = source,
          cursorBrush = SolidColor(Palette.green),
          decorationBox = { inner ->
            Box {
              // The example, drawn here so it is always quiet grey and gives the box its two lines.
              if (text.isEmpty()) {
                LoroText(
                  w("Cobro 3 el pie de pintura interior y 65 la hora", "I charge 3 a foot for interior painting and 65 an hour"),
                  TypeStyle.Body, Palette.muted.copy(alpha = 0.55f),
                )
              }
              inner()
            }
          },
        )
      }
      if (error != null) NoticeLine(NoticeKind.Bad, error)
      // With nothing written yet, Leer puts the cursor in the box instead of sitting there grey.
      LoroButton(
        if (reading) w("Leyendo…", "Reading…") else w("Leer", "Read"),
        onClick = {
          if (canRead) {
            focusManager.clearFocus()
            onRead()
          } else {
            focusOn(focus)
          }
        },
        kind = ButtonKind.Strong, size = ButtonSize.Regular, busy = reading,
      )
    }
  }
}

/** Puts the cursor in a field, when the field is on screen. */
private fun focusOn(focus: FocusRequester) {
  try {
    focus.requestFocus()
  } catch (_: IllegalStateException) {
    // The field isn't there yet: nothing to focus.
  }
}

// MARK: A line of the list

/** One price as it reads: the job, then the price as the main thing with its unit under it. */
@Composable
internal fun PriceRow(line: PriceLine, lang: Lang, missing: List<PricesLogic.Missing>, onOpen: () -> Unit) {
  val w = Words(lang)
  val name = PricesLogic.trimmed(line.description)
  val unsaved = PricesLogic.changed(line)
  val cents = PricesLogic.shownCents(line)
  val spoken = "$name, ${if (cents == null) "" else Money.format(cents, lang)} ${line.unit.per(lang)}"
  Pressable(
    onClick = onOpen,
    modifier = Modifier.fillMaxWidth().semantics { contentDescription = spoken },
    amount = 0.98f,
    alignment = Alignment.CenterStart,
  ) {
    // Side by side while the job's name keeps a readable width; a big price ("$1,000,000.00" on
    // a small phone) goes under the name instead of squeezing it. The price is never cut.
    NameAndPrice(Modifier.fillMaxWidth().heightIn(min = 60.dp).padding(horizontal = Space.md, vertical = Space.sm)) {
      Column(verticalArrangement = Arrangement.spacedBy(Space.xxs)) {
        LoroText(
          if (name.isEmpty()) w("Sin nombre", "No name") else name,
          TypeStyle.BodyStrong, if (name.isEmpty()) Palette.muted else Palette.ink, maxLines = 4,
        )
        if (unsaved) StatusPill(w("Sin guardar", "Not saved"), PillTone.Wait)
        for (m in missing) {
          LoroText(m.message(lang), TypeStyle.Caption, Palette.bad)
        }
      }
      Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.sm)) {
        Column(horizontalAlignment = Alignment.End) {
          if (cents != null) {
            LoroText(Money.format(cents, lang), TypeStyle.Heading, maxLines = 1)
          } else {
            LoroText("\$ —", TypeStyle.Heading, Palette.muted, maxLines = 1)
          }
          LoroText(line.unit.per(lang), TypeStyle.Caption, Palette.muted, maxLines = 1)
        }
        LoroGlyph(LoroIcon.Edit, tint = Palette.muted.copy(alpha = 0.7f), size = 16.dp)
      }
    }
  }
}

/**
 * Two children: a name and, at the end, a price. Side by side while the name keeps `minName` of
 * width; otherwise the price goes under the name, still at the end.
 */
@Composable
private fun NameAndPrice(modifier: Modifier = Modifier, minName: Dp = 104.dp, gap: Dp = Space.sm, content: @Composable () -> Unit) {
  Layout(content = content, modifier = modifier) { measurables, constraints ->
    val g = gap.roundToPx()
    val under = Space.xs.roundToPx()
    val loose = constraints.copy(minWidth = 0, minHeight = 0)
    val price = measurables.getOrNull(1)?.measure(loose)
    val pw = price?.width ?: 0
    val ph = price?.height ?: 0
    val bounded = constraints.hasBoundedWidth
    val room = if (bounded) constraints.maxWidth - pw - g else 0
    val side = !bounded || room >= minName.roundToPx()
    val nameLimit = if (!bounded) loose else loose.copy(maxWidth = if (side) room else constraints.maxWidth)
    val name = measurables.getOrNull(0)?.measure(nameLimit)
    val nw = name?.width ?: 0
    val nh = name?.height ?: 0
    val width = if (bounded) constraints.maxWidth else maxOf(nw + g + pw, constraints.minWidth)
    val inner = if (side) maxOf(nh, ph) else nh + under + ph
    val height = maxOf(inner, constraints.minHeight)
    val top = (height - inner) / 2
    layout(width, height) {
      if (side) {
        name?.placeRelative(0, (height - nh) / 2)
        price?.placeRelative(width - pw, (height - ph) / 2)
      } else {
        name?.placeRelative(0, top)
        price?.placeRelative(maxOf(0, width - pw), top + nh + under)
      }
    }
  }
}

/** The same line open: the job, the price on the number pad, what one unit is, and the way out. */
@Composable
internal fun PriceEditor(
  line: PriceLine,
  onChange: (PriceLine) -> Unit,
  lang: Lang,
  missing: List<PricesLogic.Missing>,
  removing: Boolean,
  onRemove: () -> Unit,
  onDone: () -> Unit,
) {
  val w = Words(lang)
  val focus = remember { FocusRequester() }
  val cents = line.cents
  // A line just added opens with the cursor in it (which also brings it into view above the keyboard).
  LaunchedEffect(line.id) {
    if (line.isNew && PricesLogic.isBlank(line)) focusOn(focus)
  }
  Column(
    modifier = Modifier.fillMaxWidth().background(Palette.sunSoft.copy(alpha = 0.45f)).padding(Space.md),
    verticalArrangement = Arrangement.spacedBy(Space.sm),
  ) {
    LoroField(
      w("Trabajo", "Job"), line.description,
      onValueChange = { onChange(line.copy(description = it)) },
      placeholder = w("Pintura interior", "Interior painting"),
      error = if (missing.contains(PricesLogic.Missing.DESCRIPTION)) PricesLogic.Missing.DESCRIPTION.message(lang) else null,
      focusRequester = focus,
    )
    LoroField(
      w("Precio (\$)", "Price (\$)"), line.price,
      onValueChange = { onChange(line.copy(price = PricesLogic.cleanPrice(it))) },
      placeholder = "0.00",
      kind = FieldKind.Number,
      error = if (missing.contains(PricesLogic.Missing.PRICE)) PricesLogic.Missing.PRICE.message(lang) else null,
    )
    Column {
      LoroText(w("Se cobra por", "Charged per"), TypeStyle.Caption, Palette.muted)
      Flow(modifier = Modifier.fillMaxWidth(), spacing = Space.xs, lineSpacing = 0.dp) {
        for (unit in PriceUnit.entries) {
          Chip(unit.label(lang), onClick = { onChange(line.copy(unit = unit)) }, on = line.unit == unit)
        }
      }
    }
    if (cents != null) {
      LoroText("${Money.format(cents, lang)} ${line.unit.per(lang)}", TypeStyle.Support, Palette.muted, maxLines = 1, shrink = true)
    }
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.xs)) {
      LoroButton(w("Quitar", "Remove"), onClick = onRemove, kind = ButtonKind.Danger, size = ButtonSize.Compact, fill = false, busy = removing)
      Spacer(Modifier.weight(1f))
      LoroButton(w("Listo", "Done"), onClick = onDone, kind = ButtonKind.Quiet, size = ButtonSize.Compact, fill = false)
    }
  }
}

// MARK: A common job

/** A job most people in his trade charge for, with the unit already there: he only types the number. */
@Composable
internal fun StarterRow(starter: PriceStarter, lang: Lang, price: String, onPrice: (String) -> Unit, problem: String?) {
  val w = Words(lang)
  val filled = PricesLogic.cents(price) != null
  Row(
    modifier = Modifier.fillMaxWidth().heightIn(min = 60.dp).padding(horizontal = Space.md, vertical = Space.sm),
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.spacedBy(Space.sm),
  ) {
    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
      LoroText(starter.description, TypeStyle.BodyStrong, maxLines = 3)
      // The trade and the unit; they wrap on a narrow phone rather than being cut.
      LoroText("${PricesLogic.tradeName(starter.trade, lang)} · ${starter.unit.per(lang)}", TypeStyle.Caption, Palette.muted, maxLines = 2)
      if (filled) StatusPill(w("Sin guardar", "Not saved"), PillTone.Wait, Modifier.padding(top = 2.dp))
      if (problem != null) LoroText(problem, TypeStyle.Caption, Palette.bad)
    }
    PriceBox(price, onPrice, label = "${starter.description}, ${starter.unit.per(lang)}", bad = problem != null)
  }
}

/**
 * Loro's guide under a row: what is typical, the amounts to tap, and a word when the price in the
 * box is far from it. It only guides: nothing is filled in until he taps an amount.
 *
 * @param range the range as this screen reads it ("$2.50–$4.50 por pie² en MD").
 * @param detail what follows the bold line: the note, and his own number when it is worth saying.
 * @param none what to say when Loro has no guide for the job.
 * @param priceCents the price in the box now; null when empty or not an amount.
 * @param caution the "it's a guide, not a quote" line, when this row carries its own.
 */
@Composable
internal fun GuideBlock(
  view: GuideView,
  lang: Lang,
  range: (PriceGuide) -> String,
  detail: (GuideView.Ok) -> String,
  none: String,
  priceCents: Int?,
  onUse: (Int) -> Unit,
  modifier: Modifier = Modifier,
  caution: String? = null,
) {
  val w = Words(lang)
  Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Space.xxs)) {
    when (view) {
      is GuideView.Busy -> LoroText(GuideLogic.busy(w), TypeStyle.Caption, Palette.muted)
      is GuideView.None -> LoroText(none, TypeStyle.Caption, Palette.muted)
      is GuideView.Bad -> LoroText(view.text, TypeStyle.Caption, Palette.bad)
      is GuideView.Ok -> {
        LoroText(GuideLogic.lead(range(view.guide), w), TypeStyle.Support, Palette.ink, weight = FontWeight.SemiBold)
        val more = detail(view)
        if (more.isNotEmpty()) LoroText(more, TypeStyle.Caption, Palette.muted)
        Flow(modifier = Modifier.fillMaxWidth(), spacing = Space.xs, lineSpacing = 0.dp) {
          for (c in GuideLogic.amounts(view.guide)) {
            val spoken = GuideLogic.useLabel(c, lang)
            Chip(GuideLogic.money(c, lang), onClick = { onUse(c) }, modifier = Modifier.semantics { contentDescription = spoken }, on = priceCents == c)
          }
        }
        val warn = if (priceCents == null) "" else GuideLogic.warning(priceCents, view.guide, w)
        if (warn.isNotEmpty()) LoroText(warn, TypeStyle.Caption, Palette.warn)
        if (caution != null) LoroText(caution, TypeStyle.Caption, Palette.muted)
      }
    }
  }
}
