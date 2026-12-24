package com.loroai.app.onboarding

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.constrainHeight
import androidx.compose.ui.unit.constrainWidth
import androidx.compose.ui.unit.dp
import com.loroai.app.data.Lang
import com.loroai.app.data.Words
import com.loroai.app.kit.ChoiceRow
import com.loroai.app.kit.IconLook
import com.loroai.app.kit.LocalCompact
import com.loroai.app.kit.LocalReduceMotion
import com.loroai.app.kit.LoroButton
import com.loroai.app.kit.LoroField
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
import com.loroai.app.kit.Sizes
import com.loroai.app.kit.Space
import com.loroai.app.kit.TypeStyle
import com.loroai.app.kit.arrives

// Small pieces the sign-in, sign-up and setup screens share. Each is built from Loro's tokens and
// components; none of them is a new look.

/**
 * A fixed moment, for still pictures of these screens: Loro and the collage hold still at it,
 * nothing slides in, and no keypad comes up by itself. Null (always, in the real app) runs live.
 */
internal val LocalFrozenAt = compositionLocalOf<Double?> { null }

/** Whatever is inside rises into place the moment it first shows. */
@Composable
internal fun Appear(modifier: Modifier = Modifier, content: @Composable () -> Unit) {
  val frozen = LocalFrozenAt.current != null
  var shown by remember { mutableStateOf(false) }
  LaunchedEffect(Unit) { shown = true }
  Box(modifier.arrives(0, shown || frozen)) { content() }
}

/** Chips that wrap onto as many lines as they need. Each line's pieces are centred on it. */
@Composable
internal fun Flow(modifier: Modifier = Modifier, spacing: Dp = Space.xs, lineSpacing: Dp = 0.dp, content: @Composable () -> Unit) {
  Layout(content = content, modifier = modifier) { measurables, constraints ->
    val gap = spacing.roundToPx()
    val lineGap = lineSpacing.roundToPx()
    val widest = constraints.maxWidth
    val placeables = measurables.map { it.measure(Constraints(maxWidth = widest)) }
    val xs = IntArray(placeables.size)
    val rows = IntArray(placeables.size)
    val rowTops = mutableListOf<Int>()
    val rowHeights = mutableListOf<Int>()
    var x = 0
    var top = 0
    var rowHeight = 0
    var used = 0
    placeables.forEachIndexed { i, p ->
      if (x > 0 && x + p.width > widest) {
        rowTops.add(top)
        rowHeights.add(rowHeight)
        top += rowHeight + lineGap
        x = 0
        rowHeight = 0
      }
      xs[i] = x
      rows[i] = rowTops.size
      x += p.width + gap
      rowHeight = maxOf(rowHeight, p.height)
      used = maxOf(used, x - gap)
    }
    rowTops.add(top)
    rowHeights.add(rowHeight)
    val height = if (placeables.isEmpty()) 0 else top + rowHeight
    layout(constraints.constrainWidth(used), constraints.constrainHeight(height)) {
      placeables.forEachIndexed { i, p ->
        val row = rows[i]
        p.placeRelative(xs[i], rowTops[row] + (rowHeights[row] - p.height) / 2)
      }
    }
  }
}

/** A sentence about something that went wrong, when it doesn't belong under one field. */
@Composable
internal fun ErrorNote(text: String, modifier: Modifier = Modifier) {
  ErrorNote(listOf(text), modifier)
}

@Composable
internal fun ErrorNote(lines: List<String>, modifier: Modifier = Modifier) {
  Appear(modifier) {
    Row(
      modifier = Modifier
        .fillMaxWidth()
        .background(Palette.badSoft, RoundedCornerShape(Radius.md))
        .padding(Space.sm)
        .semantics(mergeDescendants = true) {},
      horizontalArrangement = Arrangement.spacedBy(Space.xs),
    ) {
      LoroGlyph(LoroIcon.Error, tint = Palette.bad, size = 18.dp, modifier = Modifier.padding(top = 2.dp))
      Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(Space.xxs)) {
        for (line in lines) LoroText(line, TypeStyle.Support, Palette.bad)
      }
    }
  }
}

/** The line under a group of choices when one is still missing. */
@Composable
internal fun IssueLine(text: String, modifier: Modifier = Modifier) {
  Appear(modifier) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.xxs)) {
      LoroGlyph(LoroIcon.Error, tint = Palette.bad, size = 16.dp)
      LoroText(text, TypeStyle.Caption, Palette.bad)
    }
  }
}

/** A second question inside a step: its line, and a quieter line of help. */
@Composable
internal fun AsideHeading(title: String, hint: String? = null, modifier: Modifier = Modifier) {
  Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Space.xxs)) {
    LoroText(title, TypeStyle.Heading, modifier = Modifier.semantics { heading() })
    if (hint != null) LoroText(hint, TypeStyle.Support, Palette.muted)
  }
}

/** The top of a screen that isn't a set of questions: just the way back, where WizardBar puts it. */
@Composable
internal fun PlainBackBar(label: String, onBack: () -> Unit) {
  Row(Modifier.fillMaxWidth().padding(horizontal = Space.sm)) {
    LoroIconButton(LoroIcon.Back, label = label, onClick = onBack, look = IconLook.Plain)
  }
}

/** Two answers side by side: yes or no. `chosen` is 0, 1, or null when nothing is chosen yet. */
@Composable
internal fun PairChoice(first: String, second: String, chosen: Int?, pick: (Int) -> Unit) {
  Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(Space.xs)) {
    ChoiceRow(first, on = chosen == 0, onClick = { pick(0) }, modifier = Modifier.weight(1f))
    ChoiceRow(second, on = chosen == 1, onClick = { pick(1) }, modifier = Modifier.weight(1f))
  }
}

/** Looks like a field, opens a list: the state, the country. */
@Composable
internal fun SelectRow(label: String, value: String?, placeholder: String, error: String?, onClick: () -> Unit, modifier: Modifier = Modifier) {
  val shape = RoundedCornerShape(Radius.md)
  val ring by animateColorAsState(if (error != null) Palette.bad else Palette.line, Motion.quick(), label = "ring")
  Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Space.xs)) {
    LoroText(label, TypeStyle.Caption, Palette.muted)
    Pressable(
      onClick = onClick,
      amount = 0.98f,
      modifier = Modifier.fillMaxWidth().semantics { contentDescription = label },
    ) {
      Row(
        modifier = Modifier
          .fillMaxWidth()
          .heightIn(min = Sizes.field)
          .background(Palette.surface, shape)
          .border(if (error != null) 2.dp else 1.dp, ring, shape)
          .padding(horizontal = Space.md),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Space.xs),
      ) {
        LoroText(
          value ?: placeholder, TypeStyle.Body,
          if (value == null) Palette.muted.copy(alpha = 0.7f) else Palette.ink,
          modifier = Modifier.weight(1f), maxLines = 1, shrink = true,
        )
        LoroGlyph(LoroIcon.ExpandMore, tint = Palette.muted, size = 20.dp)
      }
    }
    if (error != null) IssueLine(error)
  }
}

/**
 * The list a SelectRow opens, as a page laid over the questions: a title, a search box when the
 * list is long, and the choices. It opens on the one already chosen.
 */
@Composable
internal fun OptionSheet(
  title: String,
  options: List<Place>,
  chosen: String,
  lang: Lang,
  pick: (Place) -> Unit,
  close: () -> Unit,
  searchable: Boolean = false,
) {
  val w = Words(lang)
  var query by remember { mutableStateOf("") }
  val shown = if (searchable) Places.search(options, query, lang) else options
  val list = rememberLazyListState()
  LaunchedEffect(Unit) {
    // Open on the one already chosen, so it isn't lost far down the list.
    val at = options.indexOfFirst { it.code == chosen }
    if (at > 2) list.scrollToItem(at - 2)
  }
  // The empty pointer handler keeps taps on the bare page from reaching the questions underneath.
  Column(Modifier.fillMaxSize().background(Palette.page).pointerInput(Unit) {}) {
    Row(
      modifier = Modifier.fillMaxWidth().padding(horizontal = Space.screen).padding(top = Space.md, bottom = Space.sm),
      verticalAlignment = Alignment.CenterVertically,
      horizontalArrangement = Arrangement.spacedBy(Space.xs),
    ) {
      LoroText(title, TypeStyle.Title, modifier = Modifier.weight(1f).semantics { heading() }, maxLines = 2)
      LoroIconButton(LoroIcon.Close, label = w("Cerrar", "Close"), onClick = close)
    }
    if (searchable) {
      LoroField(
        w("Buscar", "Search"), query, onValueChange = { query = it },
        modifier = Modifier.padding(horizontal = Space.screen).padding(bottom = Space.sm),
        placeholder = w("Maryland, Texas…", "Maryland, Texas…"),
      )
    }
    LazyColumn(
      modifier = Modifier.weight(1f).fillMaxWidth(),
      state = list,
      contentPadding = PaddingValues(start = Space.screen, end = Space.screen, bottom = Space.xl),
      verticalArrangement = Arrangement.spacedBy(Space.xs),
    ) {
      items(shown, key = { it.code }) { place ->
        ChoiceRow(place.name(lang), on = place.code == chosen, onClick = { pick(place) })
      }
      if (shown.isEmpty()) {
        item {
          LoroText(
            w("No encuentro ese estado. Revisa cómo se escribe.", "I can't find that state. Check the spelling."),
            TypeStyle.Support, Palette.muted,
            modifier = Modifier.fillMaxWidth().padding(vertical = Space.xl), align = TextAlign.Center,
          )
        }
      }
    }
  }
}

/**
 * Shows one step at a time and slides between them: forward from the right, back from the left.
 * With the phone set to remove animations, one simply fades into the next.
 */
@Composable
internal fun <S> StepStage(step: S, index: (S) -> Int, modifier: Modifier = Modifier, content: @Composable (S) -> Unit) {
  val reduce = LocalReduceMotion.current
  AnimatedContent(
    targetState = step,
    modifier = modifier.fillMaxWidth(),
    transitionSpec = {
      if (reduce) {
        fadeIn(Motion.calm()) togetherWith fadeOut(Motion.calm())
      } else {
        Motion.step(index(targetState) >= index(initialState))
      }
    },
    label = "step",
  ) { shown ->
    Box(Modifier.fillMaxSize()) { content(shown) }
  }
}

/** The main action of a screen, held at the bottom, above the keyboard. */
@Composable
internal fun BottomActions(content: @Composable ColumnScope.() -> Unit) {
  Column(
    modifier = Modifier.fillMaxWidth().background(Palette.page).padding(horizontal = Space.screen, vertical = Space.sm),
    verticalArrangement = Arrangement.spacedBy(Space.sm),
    content = content,
  )
}

/** Where the pieces of a question sit on its page, so a missing one can be scrolled into view. */
internal class Anchors {
  var viewport: LayoutCoordinates? = null
  val places = mutableMapOf<Any, LayoutCoordinates>()

  /** Scrolls so the piece named `key` is near the top. Does nothing when it isn't on the page. */
  suspend fun reveal(key: Any, scroll: ScrollState, margin: Int) {
    val view = viewport ?: return
    val place = places[key] ?: return
    if (!view.isAttached || !place.isAttached) return
    val offset = place.positionInRoot().y - view.positionInRoot().y
    scroll.animateScrollTo((scroll.value + offset.toInt() - margin).coerceAtLeast(0))
  }
}

/** Marks a piece of a question so [Anchors.reveal] can find it. */
internal fun Modifier.anchor(anchors: Anchors, key: Any): Modifier = onGloballyPositioned { anchors.places[key] = it }

/**
 * One question in a set: Loro reacting at the top, the question, its answer, and the way forward
 * held at the bottom, above the keyboard. `secondary` is a quieter button under the main one.
 */
@Composable
internal fun QuestionStep(
  mood: LoroMood,
  title: String,
  next: String,
  onNext: () -> Unit,
  support: String? = null,
  canContinue: Boolean = true,
  busy: Boolean = false,
  scroll: ScrollState = rememberScrollState(),
  anchors: Anchors? = null,
  secondary: (@Composable () -> Unit)? = null,
  content: @Composable ColumnScope.() -> Unit,
) {
  Column(Modifier.fillMaxSize()) {
    Column(
      modifier = Modifier
        .weight(1f)
        .fillMaxWidth()
        .onGloballyPositioned { anchors?.viewport = it }
        .verticalScroll(scroll)
        .padding(horizontal = Space.screen)
        .padding(top = Space.md, bottom = Space.xl),
      verticalArrangement = Arrangement.spacedBy(Space.lg),
    ) {
      Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(Space.sm)) {
        MascotBadge(mood, diameter = 76.dp, frozenAt = LocalFrozenAt.current)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(Space.xxs)) {
          LoroText(title, TypeStyle.Title, modifier = Modifier.semantics { heading() })
          if (support != null) LoroText(support, TypeStyle.Support, Palette.muted)
        }
      }
      content()
    }
    BottomActions {
      LoroButton(next, onClick = onNext, busy = busy, enabled = canContinue)
      if (secondary != null) secondary()
    }
  }
}

/** Loro small at the top of a signed-out screen, with its one big line and a few words. */
@Composable
internal fun AuthHeader(
  mood: LoroMood,
  title: String,
  text: String,
  style: TypeStyle = TypeStyle.Display,
  /** The words under the line can go on a short screen when they only set the mood. */
  keepsText: Boolean = true,
) {
  val compact = LocalCompact.current
  Column(verticalArrangement = Arrangement.spacedBy(Space.sm)) {
    if (compact) {
      // A short screen (or the keyboard is up): Loro sits beside the line instead of above it.
      Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.sm)) {
        MascotBadge(mood, diameter = 60.dp, frozenAt = LocalFrozenAt.current)
        LoroText(title, TypeStyle.Title, modifier = Modifier.weight(1f).semantics { heading() })
      }
    } else {
      MascotBadge(mood, diameter = 96.dp, frozenAt = LocalFrozenAt.current)
      LoroText(title, style, modifier = Modifier.semantics { heading() })
    }
    if (keepsText || !compact) LoroText(text, TypeStyle.Body, Palette.muted)
  }
}

/**
 * A screen with Loro large in the middle, one big line, a few words and the way forward: the hello
 * and the "all set" of the setup, the "invite only" of sign-up. The words sit in the middle of the
 * room that's left and scroll if they ever need more; the buttons stay at the bottom.
 */
@Composable
internal fun BigMoment(
  mood: LoroMood,
  title: String,
  text: String,
  style: TypeStyle = TypeStyle.Display,
  extra: (@Composable () -> Unit)? = null,
  actions: @Composable ColumnScope.() -> Unit,
) {
  val compact = LocalCompact.current
  Column(Modifier.fillMaxSize()) {
    Column(
      modifier = Modifier
        .weight(1f)
        .fillMaxWidth()
        .verticalScroll(rememberScrollState())
        .padding(horizontal = Space.xl, vertical = Space.md),
      verticalArrangement = Arrangement.spacedBy(if (compact) Space.md else Space.xl, Alignment.CenterVertically),
      horizontalAlignment = Alignment.CenterHorizontally,
    ) {
      MascotBadge(mood, diameter = if (compact) 112.dp else 176.dp, frozenAt = LocalFrozenAt.current)
      Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(Space.xs)) {
        LoroText(title, style, modifier = Modifier.semantics { heading() }, align = TextAlign.Center)
        LoroText(text, TypeStyle.Body, Palette.muted, align = TextAlign.Center)
      }
      if (extra != null) extra()
    }
    BottomActions(actions)
  }
}

/**
 * A phone number field that keeps its shape while it's typed ("(703) 555-01"). `big` is the first
 * screen's: larger digits behind a fixed "+1".
 */
@Composable
internal fun PhoneField(
  label: String,
  value: String,
  onValueChange: (String) -> Unit,
  /** What the field should hold after an edit, given what it held before. */
  reshape: (old: String, new: String) -> String,
  modifier: Modifier = Modifier,
  placeholder: String = "",
  error: String? = null,
  big: Boolean = false,
  focusRequester: FocusRequester? = null,
  onSubmit: (() -> Unit)? = null,
) {
  ShapedField(
    label = label, value = value, onValueChange = onValueChange, reshape = reshape,
    keyboard = KeyboardOptions(keyboardType = KeyboardType.Phone), autofill = ContentType.PhoneNumber,
    modifier = modifier, placeholder = placeholder, error = error, big = big, focusRequester = focusRequester, onSubmit = onSubmit,
  )
}

/**
 * A field that takes a web address: the keyboard with "/" and ".com", and no capital letters
 * (a payment link must start with a lowercase "https://").
 */
@Composable
internal fun WebField(
  label: String,
  value: String,
  onValueChange: (String) -> Unit,
  modifier: Modifier = Modifier,
  placeholder: String = "",
  error: String? = null,
) {
  ShapedField(
    label = label, value = value, onValueChange = onValueChange, reshape = { _, new -> new },
    keyboard = KeyboardOptions(capitalization = KeyboardCapitalization.None, autoCorrectEnabled = false, keyboardType = KeyboardType.Uri),
    autofill = null, modifier = modifier, placeholder = placeholder, error = error,
  )
}

/**
 * A text field that looks like `LoroField`, for the two things `LoroField` can't do: reshape text
 * as it grows (a phone number: the cursor has to be put back at the end) and take a web address
 * (no capitals). After every edit the field holds what `reshape` gives back.
 */
@Composable
private fun ShapedField(
  label: String,
  value: String,
  onValueChange: (String) -> Unit,
  reshape: (old: String, new: String) -> String,
  keyboard: KeyboardOptions,
  autofill: ContentType?,
  modifier: Modifier = Modifier,
  placeholder: String = "",
  error: String? = null,
  big: Boolean = false,
  focusRequester: FocusRequester? = null,
  onSubmit: (() -> Unit)? = null,
) {
  val source = remember { MutableInteractionSource() }
  val focused by source.collectIsFocusedAsState()
  var held by remember { mutableStateOf(TextFieldValue(value, TextRange(value.length))) }
  // What the field shows: its own text and cursor, unless the value was changed from outside.
  val shown = if (held.text == value) held else TextFieldValue(value, TextRange(value.length))
  val shape = RoundedCornerShape(Radius.md)
  val ring by animateColorAsState(
    when {
      error != null -> Palette.bad
      focused -> Palette.green
      else -> Palette.line
    },
    Motion.quick(), label = "ring",
  )
  val type = if (big) TypeStyle.Heading else TypeStyle.Body
  val ink = Palette.ink
  Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Space.xs)) {
    if (label.isNotEmpty()) LoroText(label, TypeStyle.Caption, Palette.muted)
    Row(
      modifier = Modifier
        .fillMaxWidth()
        .heightIn(min = if (big) Sizes.field + Space.xs else Sizes.field)
        .background(Palette.surface, shape)
        .border(if (focused || error != null) 2.dp else 1.dp, ring, shape)
        .padding(horizontal = Space.md),
      verticalAlignment = Alignment.CenterVertically,
      horizontalArrangement = Arrangement.spacedBy(Space.sm),
    ) {
      if (big) {
        // The country can't be changed: Loro only texts US and Canadian numbers.
        LoroText("+1", TypeStyle.Heading)
        Box(Modifier.width(1.dp).height(Space.xl).background(Palette.line))
      }
      BasicTextField(
        value = shown,
        onValueChange = { next ->
          if (next.text == shown.text) {
            // Only the cursor moved.
            held = next
          } else {
            val shaped = reshape(shown.text, next.text)
            // The cursor goes to the end only when the text isn't what was typed.
            held = if (shaped == next.text) next else TextFieldValue(shaped, TextRange(shaped.length))
            if (shaped != value) onValueChange(shaped)
          }
        },
        modifier = Modifier
          .weight(1f)
          .then(if (focusRequester != null) Modifier.focusRequester(focusRequester) else Modifier)
          .semantics {
            if (label.isNotEmpty()) contentDescription = label
            if (autofill != null) contentType = autofill
          },
        textStyle = type.textStyle.copy(color = ink),
        keyboardOptions = keyboard.copy(imeAction = if (onSubmit != null) ImeAction.Done else ImeAction.Next),
        keyboardActions = KeyboardActions(onDone = { onSubmit?.invoke() }),
        singleLine = true,
        interactionSource = source,
        cursorBrush = SolidColor(Palette.green),
        decorationBox = { inner ->
          Box(contentAlignment = Alignment.CenterStart) {
            if (shown.text.isEmpty() && placeholder.isNotEmpty()) {
              LoroText(placeholder, type, Palette.muted.copy(alpha = if (big) 0.45f else 0.55f), maxLines = 1)
            }
            inner()
          }
        },
      )
    }
    if (error != null) IssueLine(error)
  }
}
