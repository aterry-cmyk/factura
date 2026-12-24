package com.loroai.app.onboarding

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
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.loroai.app.data.Lang
import com.loroai.app.data.PriceUnit
import com.loroai.app.data.Words
import com.loroai.app.kit.ButtonKind
import com.loroai.app.kit.ButtonSize
import com.loroai.app.kit.Card
import com.loroai.app.kit.CardTone
import com.loroai.app.kit.Chip
import com.loroai.app.kit.FieldKind
import com.loroai.app.kit.IconLook
import com.loroai.app.kit.LoroButton
import com.loroai.app.kit.LoroField
import com.loroai.app.kit.LoroIcon
import com.loroai.app.kit.LoroIconButton
import com.loroai.app.kit.LoroSpinner
import com.loroai.app.kit.LoroText
import com.loroai.app.kit.Motion
import com.loroai.app.kit.Palette
import com.loroai.app.kit.Radius
import com.loroai.app.kit.Sizes
import com.loroai.app.kit.Space
import com.loroai.app.kit.TypeStyle
import com.loroai.app.kit.rememberHaptics
import kotlinx.coroutines.launch

// What the "¿Cuánto cobras?" step shows under its question: the common jobs for his trades with a
// price to fill in, a box to tell Loro his prices in a sentence, and a way to add one by hand.
// (The same idea as the "Mis precios" screen, drawn again here with the setup's pieces.)

@Composable
internal fun SetupPricesStep(prices: SetupPricesModel, lang: Lang) {
  val w = Words(lang)
  val listed = prices.lines.filter { it.origin != SetupPriceLine.Origin.TYPED }
  val typed = prices.lines.filter { it.origin == SetupPriceLine.Origin.TYPED }
  val shape = RoundedCornerShape(Radius.lg)
  Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Space.lg)) {
    val saveError = prices.saveError
    if (saveError != null) ErrorNote(saveError)
    if (prices.load == SetupPricesModel.Load.LOADING) {
      Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.sm)) {
        LoroSpinner(size = 20.dp)
        LoroText(w("Buscando trabajos comunes de tu oficio…", "Finding common jobs for your trade…"), TypeStyle.Support, Palette.muted, modifier = Modifier.weight(1f))
      }
    }
    if (listed.isNotEmpty()) {
      Appear {
        Column(verticalArrangement = Arrangement.spacedBy(Space.xs)) {
          AsideHeading(w("Trabajos comunes", "Common jobs"), hint = w("Pon solo el precio de los que hagas.", "Just add the price for the ones you do."))
          Column(
            Modifier
              .fillMaxWidth()
              .clip(shape)
              .background(Palette.surface)
              .border(1.dp, Palette.line.copy(alpha = 0.7f), shape),
          ) {
            listed.forEachIndexed { index, line ->
              // Each row keeps its own state when another is taken off.
              key(line.id) {
                if (index > 0) {
                  Box(Modifier.padding(start = Space.md).fillMaxWidth().heightIn(min = 1.dp).background(Palette.line.copy(alpha = 0.7f)))
                }
                SetupPriceRow(
                  line = line, lang = lang,
                  onPrice = { text -> prices.change(line.id) { it.copy(price = SetupPrices.cleanPrice(text)) } },
                  onRemove = { prices.remove(line.id) },
                )
              }
            }
          }
        }
      }
    }
    TellLoro(prices, lang)
    for (line in typed) {
      key(line.id) {
        Appear {
          SetupPriceEditor(
            line = line, lang = lang,
            onChange = { changed -> prices.change(line.id) { changed } },
            onRemove = { prices.remove(line.id) },
          )
        }
      }
    }
    LoroButton(w("Agregar un precio", "Add a price"), onClick = { prices.add() }, kind = ButtonKind.Quiet, size = ButtonSize.Regular, icon = LoroIcon.Add)
  }
}

/** "Dile a Loro tus precios": type or dictate (the keyboard's own microphone), then Leer. */
@Composable
private fun TellLoro(prices: SetupPricesModel, lang: Lang) {
  val w = Words(lang)
  val scope = rememberCoroutineScope()
  val haptics = rememberHaptics()
  val focus = remember { FocusRequester() }
  val focusManager = LocalFocusManager.current
  Card(tone = CardTone.Soft) {
    Column(verticalArrangement = Arrangement.spacedBy(Space.sm)) {
      Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        LoroText(w("Dile a Loro tus precios", "Tell Loro your prices"), TypeStyle.Heading, modifier = Modifier.semantics { heading() }, maxLines = 1, shrink = true)
        LoroText(w("Escríbelos, o díctalos con el micrófono del teclado.", "Type them, or dictate with the keyboard's microphone."), TypeStyle.Caption, Palette.muted)
      }
      LoroField(
        "", prices.text, onValueChange = { prices.text = it },
        placeholder = w("Cobro 3 el pie de pintura interior y 65 la hora", "I charge 3 a foot for interior painting and 65 an hour"),
        lines = 2, enabled = !prices.reading, focusRequester = focus,
      )
      val readError = prices.readError
      if (readError != null) ErrorNote(readError)
      // With nothing written yet, Leer puts the cursor in the box instead of sitting there grey.
      LoroButton(
        if (prices.reading) w("Leyendo…", "Reading…") else w("Leer", "Read"),
        onClick = {
          if (prices.canRead) {
            focusManager.clearFocus()
            scope.launch {
              if (prices.read(lang)) haptics.select() else haptics.warning()
            }
          } else {
            try {
              focus.requestFocus()
            } catch (_: IllegalStateException) {
              // The box isn't on screen.
            }
          }
        },
        kind = ButtonKind.Strong, size = ButtonSize.Regular, busy = prices.reading,
      )
    }
  }
}

/** A job that already has its name and unit (a common job, or one Loro read): only the price to type. */
@Composable
private fun SetupPriceRow(line: SetupPriceLine, lang: Lang, onPrice: (String) -> Unit, onRemove: () -> Unit) {
  val w = Words(lang)
  val bad = SetupPrices.badPrice(line)
  Row(
    modifier = Modifier.fillMaxWidth().heightIn(min = 60.dp).padding(horizontal = Space.md, vertical = Space.sm),
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.spacedBy(Space.sm),
  ) {
    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
      LoroText(line.description, TypeStyle.BodyStrong, maxLines = 3)
      LoroText(line.unit.per(lang), TypeStyle.Caption, Palette.muted, maxLines = 1)
      if (bad) LoroText(w("Pon un precio mayor que cero.", "Enter a price above zero."), TypeStyle.Caption, Palette.bad)
    }
    SetupPriceBox(text = line.price, onChange = onPrice, label = line.description + ", " + line.unit.per(lang), bad = bad)
    // Only what Loro read can be taken off; the common jobs just stay empty.
    if (line.origin == SetupPriceLine.Origin.READ) {
      LoroIconButton(LoroIcon.Close, label = w("Quitar", "Remove") + ": " + line.description, onClick = onRemove, look = IconLook.Plain, diameter = 32.dp)
    }
  }
}

/** A price he is adding by hand: the job, what one unit is, and the price. */
@Composable
private fun SetupPriceEditor(line: SetupPriceLine, lang: Lang, onChange: (SetupPriceLine) -> Unit, onRemove: () -> Unit) {
  val w = Words(lang)
  Card {
    Column(verticalArrangement = Arrangement.spacedBy(Space.sm)) {
      LoroField(w("Trabajo", "Job"), line.description, onValueChange = { onChange(line.copy(description = it)) }, placeholder = w("Pintura interior", "Interior painting"))
      LoroField(
        w("Precio (\$)", "Price (\$)"), line.price, onValueChange = { onChange(line.copy(price = SetupPrices.cleanPrice(it))) },
        placeholder = "0.00", kind = FieldKind.Number,
        error = if (SetupPrices.badPrice(line)) w("Pon un precio mayor que cero.", "Enter a price above zero.") else null,
      )
      Column {
        LoroText(w("Se cobra por", "Charged per"), TypeStyle.Caption, Palette.muted)
        Flow {
          for (unit in PriceUnit.entries) {
            Chip(unit.label(lang), onClick = { onChange(line.copy(unit = unit)) }, on = line.unit == unit)
          }
        }
      }
      LoroButton(w("Quitar", "Remove"), onClick = onRemove, kind = ButtonKind.Danger, size = ButtonSize.Compact, fill = false)
    }
  }
}

/** "$" and a number, for a row that already says what the price is for. */
@Composable
private fun SetupPriceBox(text: String, onChange: (String) -> Unit, label: String, bad: Boolean = false) {
  val source = remember { MutableInteractionSource() }
  val focused by source.collectIsFocusedAsState()
  val shape = RoundedCornerShape(Radius.md)
  val ring by animateColorAsState(if (bad) Palette.bad else if (focused) Palette.green else Palette.line, Motion.quick(), label = "ring")
  val ink = Palette.ink
  Row(
    // A control's own width, like a button's height: room for "$ 12500.00".
    modifier = Modifier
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
      value = text,
      onValueChange = onChange,
      modifier = Modifier.weight(1f).semantics { contentDescription = label },
      textStyle = TypeStyle.BodyStrong.textStyle.copy(color = ink, textAlign = TextAlign.End),
      keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal, imeAction = ImeAction.Next),
      singleLine = true,
      interactionSource = source,
      cursorBrush = SolidColor(Palette.green),
      decorationBox = { inner ->
        Box(contentAlignment = Alignment.CenterEnd) {
          // The example is drawn here, so it is always quiet grey and never reads as a typed price.
          if (text.isEmpty()) LoroText("0.00", TypeStyle.Body, Palette.muted.copy(alpha = 0.45f), maxLines = 1)
          inner()
        }
      },
    )
  }
}
