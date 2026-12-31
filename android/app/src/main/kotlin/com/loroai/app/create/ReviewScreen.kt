package com.loroai.app.create

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.ScrollState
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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.loroai.app.data.Lang
import com.loroai.app.data.Money
import com.loroai.app.data.PriceSource
import com.loroai.app.docs.GuideBlock
import com.loroai.app.docs.GuideLogic
import com.loroai.app.docs.GuideView
import com.loroai.app.kit.ButtonKind
import com.loroai.app.kit.ButtonSize
import com.loroai.app.kit.Card
import com.loroai.app.kit.Chip
import com.loroai.app.kit.Elevation
import com.loroai.app.kit.FieldKind
import com.loroai.app.kit.Hairline
import com.loroai.app.kit.IconLook
import com.loroai.app.kit.LocalCompact
import com.loroai.app.kit.LoroButton
import com.loroai.app.kit.LoroField
import com.loroai.app.kit.LoroGlyph
import com.loroai.app.kit.LoroIcon
import com.loroai.app.kit.LoroIconButton
import com.loroai.app.kit.LoroMood
import com.loroai.app.kit.LoroSpinner
import com.loroai.app.kit.LoroText
import com.loroai.app.kit.Motion
import com.loroai.app.kit.Palette
import com.loroai.app.kit.PillTone
import com.loroai.app.kit.Pressable
import com.loroai.app.kit.Radius
import com.loroai.app.kit.Screen
import com.loroai.app.kit.SectionLabel
import com.loroai.app.kit.Sizes
import com.loroai.app.kit.Space
import com.loroai.app.kit.StatusPill
import com.loroai.app.kit.TypeStyle
import com.loroai.app.kit.arrives
import com.loroai.app.kit.elevation
import com.loroai.app.kit.rememberHaptics
import kotlinx.coroutines.launch

// The main screen: everything Loro wrote, on one page to check and fix. What he said at the top,
// the client, each line with its price, the totals, and the details in plain words (changed on
// their own page). The one button at the bottom saves it — and says why it can't yet.
// (native/Sources/LoroCreate/ReviewView.swift)

/**
 * @param scroll where the page is scrolled to; kept by the flow so coming back from the details
 *   returns to the same place.
 * @param contactOpen the client's company, email and phone are showing.
 * @param animateIn the page is arriving for the first time (its pieces rise in one by one).
 * @param onSave save the document (the flow runs it, so leaving this page doesn't cut it short).
 */
@Composable
fun ReviewScreen(
  model: CreateModel,
  scroll: ScrollState,
  contactOpen: Boolean,
  onContactOpen: () -> Unit,
  animateIn: Boolean,
  onArrived: () -> Unit,
  onOpenTerms: () -> Unit,
  onSave: () -> Unit,
  onClose: () -> Unit,
) {
  Screen {
    ReviewPage(model, scroll, contactOpen, onContactOpen, animateIn, onArrived, onOpenTerms, onSave, onClose)
  }
}

/** The page itself, inside `Screen` so it can read `LocalCompact`. */
@Composable
private fun ReviewPage(
  model: CreateModel,
  scroll: ScrollState,
  contactOpen: Boolean,
  onContactOpen: () -> Unit,
  animateIn: Boolean,
  onArrived: () -> Unit,
  onOpenTerms: () -> Unit,
  onSave: () -> Unit,
  onClose: () -> Unit,
) {
  val lang = model.lang
  val t = CreateText(lang)
  val scope = rememberCoroutineScope()
  val haptics = rememberHaptics()
  val draft = model.draft
  val problems = model.problems
  val saved = model.savedId != null
  val unconfirmed = draft.lines.any { it.needsConfirm }
  // Whether the page was arriving for the first time when it was drawn (the flow flips `animateIn`
  // as soon as it has arrived; what is already moving keeps moving).
  val arriving = remember { animateIn }
  var shown by remember { mutableStateOf(!arriving) }
  // False only while the page is first being drawn: lines added after that rise in on their own.
  var settled by remember { mutableStateOf(false) }
  LaunchedEffect(Unit) {
    shown = true
    settled = true
    onArrived()
  }
  // Saved clients for the name on screen, a moment after the typing stops (and when the page opens).
  LaunchedEffect(draft.customer.name) { model.customerNameChanged() }
  LaunchedEffect(saved) {
    if (saved) scroll.animateScrollTo(0)
  }

  Column(Modifier.fillMaxSize()) {
    CreateTop(lang = lang, close = onClose) {
      // A saved document keeps its kind: an invoice doesn't become an estimate by editing it.
      if (model.editing) {
        LoroText(t.editTitle(draft.kind), TypeStyle.Heading, modifier = Modifier.weight(1f), maxLines = 1, shrink = true)
      } else {
        KindSwitch(kind = draft.kind, lang = lang, modifier = Modifier.weight(1f)) { model.setKind(it) }
      }
    }
    Column(
      modifier = Modifier
        .weight(1f)
        .fillMaxWidth()
        .verticalScroll(scroll)
        .padding(horizontal = Space.screen)
        .padding(bottom = Space.xl),
      verticalArrangement = Arrangement.spacedBy(Space.lg),
    ) {
      // MARK: Loro
      Column(
        modifier = Modifier.fillMaxWidth().padding(top = Space.xs).arrives(0, shown),
        verticalArrangement = Arrangement.spacedBy(Space.xs),
      ) {
        val mood: LoroMood = when {
          saved -> LoroMood.Celebrating
          model.saveErrors.isNotEmpty() -> LoroMood.Sorry
          unconfirmed -> LoroMood.Curious
          else -> LoroMood.Attentive
        }
        LoroSays(mood) {
          if (saved) {
            LoroText(if (model.editing) t.savedChanges(draft.kind) else t.saved(draft.kind), TypeStyle.BodyStrong)
          } else if (model.editing) {
            LoroText(t.editHello, TypeStyle.Body)
          } else if (model.summary.isEmpty()) {
            LoroText(t.byHandHello, TypeStyle.Body)
          } else {
            FoldingSummary(text = model.summary, animated = arriving, t = t)
          }
        }
        if (draft.transcript.isNotEmpty()) {
          LoroText(
            "${t.heard}: “${draft.transcript}”", TypeStyle.Caption, Palette.muted,
            modifier = Modifier.padding(horizontal = Space.xxs), maxLines = 3,
          )
        }
      }

      // MARK: Client
      val c = draft.customer
      // His cell number and email are always asked for: without one, the document can't be sent to him.
      // The company is the one piece that stays folded until it is wanted.
      val companyOpen = contactOpen || c.company.isNotEmpty()
      val found = model.visibleSuggestions
      Column(
        modifier = Modifier.fillMaxWidth().arrives(1, shown),
        verticalArrangement = Arrangement.spacedBy(Space.sm),
      ) {
        SectionLabel(t.client)
        LongField(
          value = c.name,
          onValueChange = { v -> model.draft = model.draft.copy(customer = model.draft.customer.copy(name = v)) },
          label = t.customerName, placeholder = "Juan Pérez", minLines = 1, maxLines = 3, typing = Typing.Words,
        )
        AnimatedVisibility(visible = found.isNotEmpty(), enter = Motion.riseIn(), exit = Motion.riseOut()) {
          Wrap {
            for (s in found) {
              Chip(if (s.company.isEmpty()) s.name else "${s.name} · ${s.company}", onClick = { model.pick(s) })
            }
          }
        }
        LoroField(
          label = t.customerPhone,
          value = c.phone,
          onValueChange = { v -> model.draft = model.draft.copy(customer = model.draft.customer.copy(phone = v)) },
          placeholder = "(301) 555-0100", kind = FieldKind.Phone,
          error = if (c.phone.isEmpty()) null else problems.sentence("customer.phone"),
        )
        LongField(
          value = c.email,
          onValueChange = { v -> model.draft = model.draft.copy(customer = model.draft.customer.copy(email = v)) },
          label = t.customerEmail, placeholder = t.w("correo@ejemplo.com", "name@example.com"), minLines = 1, maxLines = 3, typing = Typing.Email,
          error = if (c.email.isEmpty()) null else problems.sentence("customer.email"),
        )
        LoroText(t.contactHint, TypeStyle.Caption, Palette.muted, modifier = Modifier.padding(horizontal = Space.xxs))
        // Where the work is done: right under how to reach the client. Optional.
        LongField(
          value = draft.jobAddress,
          onValueChange = { v -> model.draft = model.draft.copy(jobAddress = v.take(CreateRules.MAX_ADDRESS)) },
          label = t.jobAddress, placeholder = t.w("812 Maple Ave, Rockville, MD", "812 Maple Ave, Rockville, MD"),
          minLines = 1, maxLines = 3, typing = Typing.Words,
        )
        LoroText(t.jobAddressHint(draft.kind), TypeStyle.Caption, Palette.muted, modifier = Modifier.padding(horizontal = Space.xxs))
        val offer = model.addressOffer
        AnimatedVisibility(visible = offer != null, enter = Motion.riseIn(), exit = Motion.riseOut()) {
          // Kept while it leaves, so the words don't vanish before the row does.
          val last = remember { mutableStateOf(offer) }
          if (offer != null) last.value = offer
          val o = last.value
          if (o != null) {
            // A row, not a button: an address is long and has to wrap.
            val shape = RoundedCornerShape(Radius.md)
            Pressable(onClick = { model.useClientAddress() }, modifier = Modifier.fillMaxWidth(), amount = 0.98f, alignment = Alignment.CenterStart) {
              Row(
                modifier = Modifier
                  .fillMaxWidth()
                  .heightIn(min = Sizes.tap)
                  .background(Palette.surface, shape)
                  .border(1.dp, Palette.line, shape)
                  .padding(horizontal = Space.sm, vertical = Space.xs),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(Space.xs),
              ) {
                LoroGlyph(LoroIcon.Pin, tint = Palette.muted, size = 18.dp)
                LoroText(t.jobAddressUse(o.name, o.address), TypeStyle.Support, Palette.ink, modifier = Modifier.weight(1f))
              }
            }
          }
        }
        if (companyOpen) {
          LongField(
            value = c.company,
            onValueChange = { v -> model.draft = model.draft.copy(customer = model.draft.customer.copy(company = v)) },
            label = t.customerCompany, minLines = 1, maxLines = 3, typing = Typing.Words,
          )
        } else {
          LoroButton(t.addCompany, onClick = onContactOpen, kind = ButtonKind.Quiet, size = ButtonSize.Compact, fill = false, icon = LoroIcon.Add)
        }
      }

      // MARK: Lines
      Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Space.sm)) {
        SectionLabel(t.reviewItems, modifier = Modifier.arrives(2, shown))
        draft.lines.forEachIndexed { n, line ->
          key(line.id) {
            // The lines the page opens with arrive one after another; one added later just rises
            // in; coming back from the details, they are simply there.
            val added = remember { settled }
            val beat = remember { if (!added && arriving) 2 + n else 0 }
            var here by remember { mutableStateOf(!added && !arriving) }
            LaunchedEffect(Unit) { here = true }
            LineCard(
              line = line,
              number = n + 1,
              lang = lang,
              modifier = Modifier.arrives(beat, here),
              onDescription = { v -> model.draft = model.draft.withLine(line.id) { it.copy(description = v) } },
              onDetail = { v -> model.draft = model.draft.withLine(line.id) { it.copy(detail = v) } },
              onQuantity = { v -> model.draft = model.draft.withLine(line.id) { it.copy(quantity = v) } },
              setPrice = { v -> model.draft = model.draft.setPrice(line.id, v) },
              setConfirmed = { yes -> model.draft = model.draft.setConfirmed(line.id, yes) },
              remove = { model.draft = model.draft.removeLine(line.id) },
              guide = model.lineGuide(line),
              offersGuide = model.offersGuide(line),
              askGuide = { scope.launch { if (model.askLineGuide(line.id)) haptics.select() else haptics.error() } },
              useGuide = { cents -> model.useLineGuide(line.id, cents) },
              canSavePrice = CreateRules.myPriceDraft(line) != null,
              priceSave = model.priceSave(line),
              savePrice = {
                scope.launch {
                  when (model.saveAsMyPrice(line.id)) {
                    is PriceSave.State.Saved -> haptics.success()
                    is PriceSave.State.Failed -> haptics.error()
                    else -> {}
                  }
                }
              },
            )
          }
        }
        LoroButton(
          t.addItem, onClick = { model.draft = model.draft.addLine() },
          modifier = Modifier.arrives(2 + draft.lines.size, shown),
          kind = ButtonKind.Quiet, size = ButtonSize.Regular, icon = LoroIcon.Add,
        )
      }

      // MARK: Totals
      val sums = draft.totals
      Card {
        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Space.xs)) {
          MoneyRow(t.subtotal, sums.subtotalCents, lang)
          if (draft.taxEnabled) {
            val rate = draft.rate
            MoneyRow(if (rate > 0) "${t.tax} (${CreateRules.numberText(rate)}%)" else t.tax, sums.taxCents, lang)
          }
          Hairline(Modifier.padding(vertical = Space.xxs))
          Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.sm)) {
            LoroText(t.total, TypeStyle.Heading)
            LoroText(
              Money.format(sums.totalCents, lang), TypeStyle.Figure,
              modifier = Modifier.weight(1f), maxLines = 1, align = TextAlign.End, shrink = true,
            )
          }
        }
      }

      // MARK: Details
      Card {
        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Space.sm)) {
          Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.xs)) {
            LoroText(t.details, TypeStyle.Heading, modifier = Modifier.weight(1f))
            LoroButton(t.change, onClick = onOpenTerms, kind = ButtonKind.Quiet, size = ButtonSize.Compact, fill = false)
          }
          Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Space.xs)) {
            for (term in model.terms) {
              key(term.id) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(Space.sm)) {
                  LoroGlyph(termIcon(term.kind), tint = Palette.sunDeep, size = 16.dp, modifier = Modifier.padding(top = 2.dp))
                  LoroText(
                    term.text, TypeStyle.Support,
                    modifier = Modifier.weight(1f),
                    maxLines = if (term.kind == CreateRules.TermKind.NOTES) 3 else Int.MAX_VALUE,
                  )
                }
              }
            }
          }
          if (problems.inTerms) Note(problems.termsSentences, NoteTone.Bad)
        }
      }
    }

    // MARK: The button
    Column(Modifier.fillMaxWidth().background(Palette.page)) {
      Hairline()
      Column(
        modifier = Modifier.fillMaxWidth().padding(horizontal = Space.screen).padding(top = Space.xs, bottom = Space.sm),
        verticalArrangement = Arrangement.spacedBy(Space.xs),
      ) {
        val reason = problems.reason
        if (model.saveErrors.isNotEmpty()) {
          Note(model.saveErrors.take(3), NoteTone.Bad)
        } else if (!saved && reason != null) {
          LoroText(
            reason, TypeStyle.Caption,
            if (problems.unconfirmed && reason == t.confirmAll) Palette.warn else Palette.muted,
            modifier = Modifier.fillMaxWidth(), align = TextAlign.Center,
          )
        }
        LoroButton(
          if (model.editing) {
            if (model.saving) t.savingChanges else if (saved) t.changesSaved(draft.kind) else t.saveChanges
          } else {
            if (model.saving) t.creating else if (saved) t.created(draft.kind) else t.create(draft.kind)
          },
          onClick = onSave,
          busy = model.saving,
          // While it saves the button keeps its colour: it's working, not unavailable.
          enabled = model.canContinue || model.saving,
        )
      }
    }
  }
}

private fun termIcon(kind: CreateRules.TermKind): ImageVector = when (kind) {
  CreateRules.TermKind.DUE -> LoroIcon.Calendar
  CreateRules.TermKind.REMINDERS -> LoroIcon.Bell
  CreateRules.TermKind.TAX -> LoroIcon.Calculator
  CreateRules.TermKind.LATE_FEE -> LoroIcon.Clock
  CreateRules.TermKind.PAY -> LoroIcon.Card
  CreateRules.TermKind.LANGUAGE -> LoroIcon.Globe
  CreateRules.TermKind.NOTES -> LoroIcon.Document
}

@Composable
private fun MoneyRow(label: String, cents: Int, lang: Lang) {
  Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.sm)) {
    LoroText(label, TypeStyle.Support, Palette.muted, modifier = Modifier.weight(1f), maxLines = 1, shrink = true)
    LoroText(Money.format(cents, lang), TypeStyle.BodyStrong, maxLines = 1, align = TextAlign.End)
  }
}

// MARK: What Loro said

/**
 * Loro's summary, a few words at a time. A long one (many lines, long names) folds after a few
 * lines so the page under it stays within reach; "Ver todo" opens it.
 */
@Composable
private fun FoldingSummary(text: String, animated: Boolean, t: CreateText) {
  val haptics = rememberHaptics()
  val compact = LocalCompact.current
  var open by remember { mutableStateOf(false) }
  var natural by remember { mutableIntStateOf(0) }
  val density = LocalDensity.current
  val lineHeight = with(density) { TypeStyle.Body.textStyle.lineHeight.toDp() }
  val limit = lineHeight * (if (compact) 5 else 7)
  val folds = with(density) { natural.toDp() } > limit + lineHeight
  val folded = folds && !open
  val surface = Palette.surface
  Column(Modifier.fillMaxWidth()) {
    Box(
      modifier = Modifier
        .fillMaxWidth()
        .then(if (folded) Modifier.heightIn(max = limit) else Modifier)
        .clipToBounds(),
    ) {
      // Measured at its full height even while folded, so the fold knows how long it really is.
      WordsAppearing(
        text = text,
        animated = animated,
        modifier = Modifier
          .wrapContentHeight(align = Alignment.Top, unbounded = true)
          .onSizeChanged { natural = it.height },
      )
      if (folded) {
        // Fades out at the fold, so it reads as "there's more".
        Box(
          Modifier
            .align(Alignment.BottomCenter)
            .fillMaxWidth()
            .height(lineHeight * 2)
            .background(Brush.verticalGradient(listOf(surface.copy(alpha = 0f), surface))),
        )
      }
    }
    if (folds) {
      Pressable(
        onClick = {
          haptics.select()
          open = !open
        },
        tapFeel = false,
        alignment = Alignment.CenterStart,
        modifier = Modifier.heightIn(min = Sizes.tap).widthIn(min = Sizes.tap),
      ) {
        LoroText(if (open) t.showLess else t.showAll, TypeStyle.Caption, Palette.green, weight = FontWeight.SemiBold)
      }
    }
  }
}

// MARK: One line

@Composable
private fun LineCard(
  line: CreateDraft.Line,
  number: Int,
  lang: Lang,
  modifier: Modifier,
  onDescription: (String) -> Unit,
  onDetail: (String) -> Unit,
  onQuantity: (String) -> Unit,
  setPrice: (String) -> Unit,
  setConfirmed: (Boolean) -> Unit,
  remove: () -> Unit,
  /** The line's price is his and complete: it can go into "Mis precios". */
  canSavePrice: Boolean,
  priceSave: PriceSave.State?,
  savePrice: () -> Unit,
  /** Loro's price guide for this line, once asked for. */
  guide: GuideView?,
  /** The line says what the work is: "¿Cuánto cobrar?" is offered. */
  offersGuide: Boolean,
  askGuide: () -> Unit,
  useGuide: (Int) -> Unit,
) {
  val t = CreateText(lang)
  val shape = RoundedCornerShape(Radius.lg)
  val edge by animateColorAsState(if (line.needsConfirm) Palette.sun else Palette.line.copy(alpha = 0.7f), Motion.quick(), label = "edge")
  Column(
    modifier = modifier
      .fillMaxWidth()
      .elevation(Elevation.card, shape)
      .background(Palette.surface, shape)
      .border(if (line.needsConfirm) 2.dp else 1.dp, edge, shape)
      .padding(Space.card),
    verticalArrangement = Arrangement.spacedBy(Space.xs),
  ) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.xs)) {
      when (line.source) {
        PriceSource.SUGGESTED -> StatusPill(t.suggested, PillTone.Wait)
        PriceSource.CATALOG -> StatusPill(t.fromBefore, PillTone.Neutral)
        else -> LoroText(t.item(number), TypeStyle.Caption, Palette.muted, weight = FontWeight.SemiBold)
      }
      Spacer(Modifier.weight(1f))
      LoroIconButton(LoroIcon.Delete, label = "${t.remove}: ${line.description}", onClick = remove, look = IconLook.Plain, diameter = 36.dp)
    }
    LongField(value = line.description, onValueChange = onDescription, placeholder = t.description, minLines = 1, maxLines = 4)
    // The sentences his client reads under the title. Shown when Loro wrote some, or to add them.
    LongField(value = line.detail, onValueChange = onDetail, placeholder = t.itemDetail, minLines = 1, maxLines = 6)
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(Space.sm)) {
      LoroField(
        label = t.quantity, value = line.quantity, onValueChange = onQuantity,
        modifier = Modifier.width(88.dp), placeholder = "1", kind = FieldKind.Number,
      )
      LoroField(
        label = t.price, value = line.price,
        // Typing a price makes it his own; the same text coming back changes nothing.
        onValueChange = { v -> if (v != line.price) setPrice(v) },
        modifier = Modifier.weight(1f), placeholder = "0.00", kind = FieldKind.Number,
      )
    }
    // Loro's guide: what is typical for this work, and three amounts to tap. It never sets a price by itself.
    if (offersGuide) {
      if (guide == null || guide is GuideView.Bad) {
        LoroButton(GuideLogic.lineButton(t.w), onClick = askGuide, kind = ButtonKind.Quiet, size = ButtonSize.Compact, fill = false)
      }
      if (guide != null) {
        GuideBlock(
          view = guide, lang = lang,
          range = { g -> GuideLogic.lineRange(g, line.quantityValue, (guide as? GuideView.Ok)?.state ?: "", lang) },
          detail = { v -> GuideLogic.detail(v.guide.note, v.yours, lang) },
          none = GuideLogic.noneForLine(t.w),
          priceCents = line.cents,
          onUse = useGuide,
          caution = GuideLogic.lineCaution(t.w),
        )
      }
    }
    if (line.source == PriceSource.SUGGESTED) {
      val basis = line.basis
      if (!basis.isNullOrEmpty()) LoroText(basis, TypeStyle.Caption, Palette.muted)
      ConfirmPrice(confirmed = line.confirmed, title = t.confirmPrice, onToggle = { setConfirmed(!line.confirmed) })
    }
    val problem = CreateRules.lineProblem(line, lang)
    val total = line.totalCents
    if (problem != null) {
      Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(Space.xxs)) {
        LoroGlyph(LoroIcon.Error, tint = Palette.bad, size = 16.dp, modifier = Modifier.padding(top = 1.dp))
        LoroText(problem, TypeStyle.Caption, Palette.bad, modifier = Modifier.weight(1f))
      }
    } else if (total != null) {
      Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.xs)) {
        LoroText(t.amount, TypeStyle.Caption, Palette.muted)
        LoroText(
          Money.format(total, lang), TypeStyle.BodyStrong,
          modifier = Modifier.weight(1f), maxLines = 1, align = TextAlign.End, shrink = true,
        )
      }
    }
    if (canSavePrice) MyPrice(state = priceSave, t = t, save = savePrice)
  }
}

/**
 * "Guardar como mi precio": a quiet line at the foot of the card. It turns into "Guardado en
 * Mis precios" with a tick, and can't be pressed again while the line says the same.
 */
@Composable
private fun MyPrice(state: PriceSave.State?, t: CreateText, save: () -> Unit) {
  Column(Modifier.fillMaxWidth()) {
    when (state) {
      is PriceSave.State.Saved -> Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.xxs)) {
        LoroGlyph(LoroIcon.CheckCircle, tint = Palette.green, size = 16.dp)
        LoroText(t.savedToMyPrices, TypeStyle.Caption, Palette.green, maxLines = 1, weight = FontWeight.SemiBold)
      }
      is PriceSave.State.Saving -> Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.xs)) {
        LoroSpinner(size = 16.dp)
        LoroText(t.savingMyPrice, TypeStyle.Caption, Palette.muted, maxLines = 1, weight = FontWeight.SemiBold)
      }
      is PriceSave.State.Failed, null -> {
        Pressable(
          onClick = save,
          alignment = Alignment.CenterStart,
          modifier = Modifier.heightIn(min = Sizes.tap).widthIn(min = Sizes.tap),
        ) {
          Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.xxs)) {
            LoroGlyph(LoroIcon.PriceTag, tint = Palette.green, size = 16.dp)
            LoroText(t.saveAsMyPrice, TypeStyle.Caption, Palette.green, maxLines = 1, weight = FontWeight.SemiBold)
          }
        }
        if (state is PriceSave.State.Failed) {
          Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(Space.xxs)) {
            LoroGlyph(LoroIcon.Error, tint = Palette.bad, size = 16.dp, modifier = Modifier.padding(top = 1.dp))
            LoroText(state.why, TypeStyle.Caption, Palette.bad, modifier = Modifier.weight(1f))
          }
        }
      }
    }
  }
}

/** "Confirmo este precio": one big, clear yes for a price Loro suggested. */
@Composable
private fun ConfirmPrice(confirmed: Boolean, title: String, onToggle: () -> Unit) {
  val haptics = rememberHaptics()
  val box = RoundedCornerShape(Radius.md)
  val fill by animateColorAsState(if (confirmed) Palette.greenSoft else Palette.sunSoft, Motion.quick(), label = "confirm")
  val edge by animateColorAsState(if (confirmed) Palette.green.copy(alpha = 0.35f) else Palette.sun, Motion.quick(), label = "confirmEdge")
  Pressable(
    onClick = {
      haptics.select()
      onToggle()
    },
    amount = 0.98f,
    tapFeel = false,
    modifier = Modifier.fillMaxWidth().semantics { selected = confirmed },
  ) {
    Row(
      modifier = Modifier
        .fillMaxWidth()
        .heightIn(min = Sizes.field)
        .background(fill, box)
        .border(1.dp, edge, box)
        .padding(horizontal = Space.md, vertical = Space.xs),
      verticalAlignment = Alignment.CenterVertically,
      horizontalArrangement = Arrangement.spacedBy(Space.sm),
    ) {
      LoroGlyph(if (confirmed) LoroIcon.CheckCircle else LoroIcon.Circle, tint = if (confirmed) Palette.green else Palette.sunDeep, size = Sizes.icon)
      LoroText(title, TypeStyle.BodyStrong, modifier = Modifier.weight(1f), maxLines = 2)
    }
  }
}
