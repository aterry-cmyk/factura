package com.loroai.app.create

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.loroai.app.data.DocKind
import com.loroai.app.data.Lang
import com.loroai.app.data.LateFee
import com.loroai.app.data.PaymentMethods
import com.loroai.app.data.Phone
import com.loroai.app.kit.BackBar
import com.loroai.app.kit.ButtonKind
import com.loroai.app.kit.ButtonSize
import com.loroai.app.kit.Chip
import com.loroai.app.kit.ChoiceRow
import com.loroai.app.kit.FieldKind
import com.loroai.app.kit.LoroButton
import com.loroai.app.kit.LoroField
import com.loroai.app.kit.LoroGlyph
import com.loroai.app.kit.LoroIcon
import com.loroai.app.kit.LoroText
import com.loroai.app.kit.Motion
import com.loroai.app.kit.Palette
import com.loroai.app.kit.Pressable
import com.loroai.app.kit.Radius
import com.loroai.app.kit.Screen
import com.loroai.app.kit.SectionLabel
import com.loroai.app.kit.Sizes
import com.loroai.app.kit.Space
import com.loroai.app.kit.StatusPill
import com.loroai.app.kit.TypeStyle
import kotlin.math.max

// The details of this document, on one page: when it's due, reminders, sales tax, a late fee, how
// to get paid, the document's language, notes, the business. Everything starts from the saved
// settings; what is changed here goes on this document and, once it's saved, becomes the starting
// point next time. (native/Sources/LoroCreate/TermsSheet.swift — a sheet on iPhone; here a full
// page inside the flow, with the system's back doing what "Listo" does.)

@Composable
fun TermsScreen(model: CreateModel, onDone: () -> Unit) {
  val t = CreateText(model.lang)
  val scroll = rememberScrollState()
  var statesOpen by remember { mutableStateOf(false) }
  var businessOpen by remember { mutableStateOf(false) }
  // The late fee's fields keep what was typed, even when it isn't a number yet.
  val startFee = remember { model.draft.lateFee }
  var lateAmount by remember { mutableStateOf(if (startFee is LateFee.Flat) CreateRules.priceText(startFee.amountCents) else "25") }
  var latePercent by remember { mutableStateOf(if (startFee is LateFee.Percent) CreateRules.numberText(startFee.percent) else "1.5") }
  var grace by remember {
    mutableStateOf(
      when (startFee) {
        is LateFee.Flat -> startFee.graceDays.toString()
        is LateFee.Percent -> startFee.graceDays.toString()
        else -> "5"
      },
    )
  }

  BackHandler(enabled = true) {
    if (statesOpen) statesOpen = false else onDone()
  }

  if (statesOpen) {
    StateList(selected = model.draft.state, lang = model.lang, onBack = { statesOpen = false }) { code ->
      model.draft = model.draft.copy(state = code)
      statesOpen = false
    }
    return
  }

  val d = model.draft
  val problems = model.problems
  val invoice = d.kind == DocKind.INVOICE

  fun graceDays(text: String): Int = minOf(90L, text.filter { it.isDigit() }.toLongOrNull() ?: 0L).toInt()

  Screen {
    Column(Modifier.fillMaxSize()) {
      BackBar(t.details, onBack = onDone, backLabel = t.back) { StatusPill(t.kind(d.kind)) }
      Column(
        modifier = Modifier
          .weight(1f)
          .fillMaxWidth()
          .verticalScroll(scroll)
          .padding(horizontal = Space.screen)
          .padding(top = Space.sm, bottom = Space.xl),
        verticalArrangement = Arrangement.spacedBy(Space.xl),
      ) {
        // MARK: When it's due, and reminders
        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Space.sm)) {
          val choices = CreateRules.dueChoices.filter { invoice || it > 0 }.toMutableList()
          // A saved number of days that isn't one of the usual ones is still shown as what it is.
          if (d.dueDays !in choices && (invoice || d.dueDays > 0)) choices.add(d.dueDays)
          Ask(if (invoice) t.qDue else t.qValid)
          Wrap {
            for (n in choices) {
              Chip(
                if (n == 0) t.onReceipt else if (invoice) t.inDays(n) else t.days(n),
                onClick = { model.draft = model.draft.copy(dueDays = n) },
                on = d.dueDays == n,
              )
            }
          }
          if (invoice) {
            Ask(t.qReminders, modifier = Modifier.padding(top = Space.sm))
            Wrap {
              for (n in CreateRules.reminderChoices) {
                Chip(
                  if (n == 0) t.never else t.everyDays(n),
                  onClick = { model.draft = model.draft.copy(reminderDays = n) },
                  on = d.reminderDays == n,
                )
              }
            }
            LoroText(t.remindersHint, TypeStyle.Caption, Palette.muted)
          }
        }

        // MARK: Sales tax
        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Space.sm)) {
          val field = RoundedCornerShape(Radius.md)
          val stateName = CreateRules.stateName(d.state) ?: t.chooseState
          val says = "${t.qState} $stateName"
          Ask(t.qState)
          Pressable(
            onClick = { statesOpen = true },
            amount = 0.98f,
            modifier = Modifier.fillMaxWidth().semantics { contentDescription = says },
          ) {
            Row(
              modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = Sizes.field)
                .background(Palette.surface, field)
                .border(1.dp, Palette.line, field)
                .padding(horizontal = Space.md),
              verticalAlignment = Alignment.CenterVertically,
              horizontalArrangement = Arrangement.spacedBy(Space.xs),
            ) {
              LoroText(
                stateName, TypeStyle.Body, if (d.state.isEmpty()) Palette.muted else Palette.ink,
                modifier = Modifier.weight(1f), maxLines = 1, shrink = true,
              )
              LoroGlyph(LoroIcon.ExpandMore, tint = Palette.muted, size = 20.dp)
            }
          }
          Ask(t.qTax, modifier = Modifier.padding(top = Space.sm))
          Row(horizontalArrangement = Arrangement.spacedBy(Space.xs)) {
            Chip(t.yes, onClick = { model.draft = model.draft.copy(taxEnabled = true) }, on = d.taxEnabled)
            Chip(t.no, onClick = { model.draft = model.draft.copy(taxEnabled = false) }, on = !d.taxEnabled)
          }
          AnimatedVisibility(visible = d.taxEnabled, enter = Motion.riseIn(), exit = Motion.riseOut()) {
            Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Space.sm)) {
              LoroField(
                label = t.taxRate,
                value = d.taxRate,
                onValueChange = { v -> model.draft = model.draft.copy(taxRate = v) },
                placeholder = "6", kind = FieldKind.Number,
                error = if (CreateRules.trimmed(d.taxRate).isEmpty()) null else problems.sentence("taxRate"),
              )
              LoroText(t.taxHint, TypeStyle.Caption, Palette.muted)
            }
          }
        }

        // MARK: Late fee
        if (invoice) {
          Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Space.sm)) {
            val fee = d.lateFee
            val kind = if (fee is LateFee.Flat) 1 else if (fee is LateFee.Percent) 2 else 0
            Ask(t.qLate)
            Wrap {
              Chip(t.lateNone, onClick = { model.draft = model.draft.copy(lateFee = LateFee.None) }, on = kind == 0)
              Chip(
                t.lateFlat,
                onClick = {
                  // The web's starting values: $25, and 5 days of grace unless some were already set.
                  val days = if (kind == 0) 5 else graceDays(grace)
                  lateAmount = "25"
                  grace = days.toString()
                  model.draft = model.draft.copy(lateFee = LateFee.Flat(amountCents = 2500, graceDays = days))
                },
                on = kind == 1,
              )
              Chip(
                t.latePercent,
                onClick = {
                  val days = if (kind == 0) 5 else graceDays(grace)
                  latePercent = "1.5"
                  grace = days.toString()
                  model.draft = model.draft.copy(lateFee = LateFee.Percent(percent = 1.5, graceDays = days))
                },
                on = kind == 2,
              )
            }
            if (kind == 1) {
              LoroField(
                label = t.lateAmount,
                value = lateAmount,
                onValueChange = { v ->
                  lateAmount = v
                  model.draft = model.draft.copy(lateFee = LateFee.Flat(amountCents = CreateRules.parseMoney(v) ?: 0, graceDays = graceDays(grace)))
                },
                kind = FieldKind.Number,
              )
            }
            if (kind == 2) {
              LoroField(
                label = t.latePercentLabel,
                value = latePercent,
                onValueChange = { v ->
                  latePercent = v
                  model.draft = model.draft.copy(lateFee = LateFee.Percent(percent = CreateRules.number(v) ?: 0.0, graceDays = graceDays(grace)))
                },
                kind = FieldKind.Number,
              )
            }
            if (kind != 0) {
              LoroField(
                label = t.graceDays,
                value = grace,
                onValueChange = { v ->
                  // Digits only, 0 to 90, as the web keeps it.
                  val days = graceDays(v)
                  grace = if (v.isNotEmpty() && v != days.toString()) days.toString() else v
                  val now = model.draft.lateFee
                  if (now is LateFee.Flat) model.draft = model.draft.copy(lateFee = now.copy(graceDays = days))
                  if (now is LateFee.Percent) model.draft = model.draft.copy(lateFee = now.copy(graceDays = days))
                },
                kind = FieldKind.Number,
              )
              val wrong = problems.sentence("lateFee")
              if (wrong != null) Note(wrong, NoteTone.Bad)
              Note(t.lateHint, NoteTone.Warn)
            }
          }
        }

        // MARK: How to get paid
        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Space.xs)) {
          val p = d.payment
          val own = d.business
          fun pay(change: (PaymentMethods) -> PaymentMethods) {
            model.draft = model.draft.copy(payment = change(model.draft.payment))
          }
          Ask(t.qPay, modifier = Modifier.padding(bottom = Space.xxs))

          val zelleOn = p.zelle?.enabled == true
          ChoiceRow(t.payZelle, on = zelleOn, onClick = {
            pay { it.copy(zelle = if (zelleOn) null else PaymentMethods.Handle(true, it.zelle?.handle ?: own.phone.removePrefix("+1"))) }
          })
          if (zelleOn) {
            PayDetail {
              LongField(
                value = p.zelle?.handle ?: "", onValueChange = { v -> pay { it.copy(zelle = PaymentMethods.Handle(true, v)) } },
                placeholder = t.zelleHandle, minLines = 1, maxLines = 2, typing = Typing.Exact,
              )
            }
          }

          val venmoOn = p.venmo?.enabled == true
          ChoiceRow(t.payVenmo, on = venmoOn, onClick = {
            pay { it.copy(venmo = if (venmoOn) null else PaymentMethods.Handle(true, it.venmo?.handle ?: "")) }
          })
          if (venmoOn) {
            PayDetail {
              LongField(
                value = p.venmo?.handle ?: "", onValueChange = { v -> pay { it.copy(venmo = PaymentMethods.Handle(true, v)) } },
                placeholder = t.venmoHandle, minLines = 1, maxLines = 2, typing = Typing.Exact,
              )
            }
          }

          val checkOn = p.check?.enabled == true
          ChoiceRow(t.payCheck, on = checkOn, onClick = {
            pay { it.copy(check = if (checkOn) null else PaymentMethods.Check(true, it.check?.payableTo ?: own.name)) }
          })
          if (checkOn) {
            PayDetail {
              LongField(
                value = p.check?.payableTo ?: "", onValueChange = { v -> pay { it.copy(check = PaymentMethods.Check(true, v)) } },
                placeholder = t.payableTo, minLines = 1, maxLines = 2, typing = Typing.Words,
              )
            }
          }

          val bankOn = p.bank?.enabled == true
          ChoiceRow(t.payBank, on = bankOn, onClick = {
            pay { it.copy(bank = if (bankOn) null else PaymentMethods.Bank(true, it.bank?.details ?: "")) }
          })
          if (bankOn) {
            PayDetail {
              LongField(
                value = p.bank?.details ?: "", onValueChange = { v -> pay { it.copy(bank = PaymentMethods.Bank(true, v)) } },
                placeholder = t.bankDetails, minLines = 2, maxLines = 5, typing = Typing.Exact,
              )
            }
          }

          val cashOn = p.cash?.enabled == true
          ChoiceRow(t.payCash, on = cashOn, onClick = {
            pay { it.copy(cash = if (cashOn) null else PaymentMethods.Cash(true)) }
          })

          val cardOn = p.card?.enabled == true
          ChoiceRow(t.payCard, on = cardOn, onClick = {
            pay { it.copy(card = if (cardOn) null else PaymentMethods.CardLink(true, it.card?.link ?: "")) }
          })
          if (cardOn) {
            val link = p.card?.link ?: ""
            PayDetail {
              LongField(
                value = link, onValueChange = { v -> pay { it.copy(card = PaymentMethods.CardLink(true, v)) } },
                placeholder = "https://", minLines = 1, maxLines = 3, typing = Typing.Exact,
                error = if (CreateRules.trimmed(link).isEmpty()) null else problems.sentence("payment.card"),
              )
            }
          }

          val otherOn = p.other?.enabled == true
          ChoiceRow(t.payOther, on = otherOn, onClick = {
            pay { it.copy(other = if (otherOn) null else PaymentMethods.Other(true, it.other?.text ?: "")) }
          })
          if (otherOn) {
            PayDetail {
              LongField(
                value = p.other?.text ?: "", onValueChange = { v -> pay { it.copy(other = PaymentMethods.Other(true, v)) } },
                placeholder = t.otherText, minLines = 1, maxLines = 4,
              )
            }
          }

          val none = problems.sentence("payment")
          if (none != null) Note(none, NoteTone.Bad, modifier = Modifier.padding(top = Space.xxs))
        }

        // MARK: Language, notes, the business
        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Space.sm)) {
          Ask(t.docLang)
          Row(horizontalArrangement = Arrangement.spacedBy(Space.xs)) {
            Chip("Español", onClick = { model.draft = model.draft.copy(docLang = Lang.ES) }, on = d.docLang == Lang.ES)
            Chip("English", onClick = { model.draft = model.draft.copy(docLang = Lang.EN) }, on = d.docLang == Lang.EN)
          }
        }

        LongField(
          value = d.notes, onValueChange = { v -> model.draft = model.draft.copy(notes = v) },
          label = t.notes, minLines = 2, maxLines = 6,
        )

        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Space.sm)) {
          val b = d.business
          val wrong = problems.sentencesUnder("business").isNotEmpty()
          SectionLabel(t.business)
          if (businessOpen || wrong) {
            LongField(
              value = b.name, onValueChange = { v -> model.draft = model.draft.copy(business = model.draft.business.copy(name = v)) },
              label = t.businessName, minLines = 1, maxLines = 2, typing = Typing.Words, error = problems.sentence("business.name"),
            )
            LoroField(
              label = t.yourName, value = b.ownerName,
              onValueChange = { v -> model.draft = model.draft.copy(business = model.draft.business.copy(ownerName = v)) },
              kind = FieldKind.Name,
            )
            LoroField(
              label = t.yourPhone, value = b.phone,
              onValueChange = { v -> model.draft = model.draft.copy(business = model.draft.business.copy(phone = v)) },
              kind = FieldKind.Phone, error = problems.sentence("business.phone"),
            )
            LoroField(
              label = t.yourEmail, value = b.email,
              onValueChange = { v -> model.draft = model.draft.copy(business = model.draft.business.copy(email = v)) },
              kind = FieldKind.Email, error = problems.sentence("business.email"),
            )
            LongField(
              value = b.address, onValueChange = { v -> model.draft = model.draft.copy(business = model.draft.business.copy(address = v)) },
              label = t.yourAddress, minLines = 1, maxLines = 3, typing = Typing.Words,
            )
          } else {
            Row(
              modifier = Modifier
                .fillMaxWidth()
                .background(Palette.surfaceSoft, RoundedCornerShape(Radius.lg))
                .padding(horizontal = Space.md, vertical = Space.sm),
              verticalAlignment = Alignment.CenterVertically,
              horizontalArrangement = Arrangement.spacedBy(Space.sm),
            ) {
              Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                LoroText(b.name, TypeStyle.BodyStrong, maxLines = 2)
                if (b.ownerName.isNotEmpty()) LoroText(b.ownerName, TypeStyle.Support, Palette.muted, maxLines = 1, shrink = true)
                if (b.phone.isNotEmpty()) LoroText(Phone.pretty(b.phone), TypeStyle.Support, Palette.muted, maxLines = 1)
              }
              LoroButton(t.change, onClick = { businessOpen = true }, kind = ButtonKind.Quiet, size = ButtonSize.Compact, fill = false)
            }
          }
        }

        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.xs)) {
          LoroGlyph(LoroIcon.Info, tint = Palette.muted, size = 16.dp)
          LoroText(t.rememberHint, TypeStyle.Caption, Palette.muted, modifier = Modifier.weight(1f))
        }
      }
      Box(Modifier.fillMaxWidth().background(Palette.page).padding(horizontal = Space.screen, vertical = Space.sm)) {
        LoroButton(t.done, onClick = onDone)
      }
    }
  }
}

/** The detail a way to pay needs, tucked under its row. */
@Composable
private fun PayDetail(content: @Composable () -> Unit) {
  Box(Modifier.fillMaxWidth().padding(start = Space.md, bottom = Space.xxs)) {
    content()
  }
}

/** The states, to pick one (or none). */
@Composable
fun StateList(selected: String, lang: Lang = Lang.ES, onBack: () -> Unit, pick: (String) -> Unit) {
  val t = CreateText(lang)
  val at = CreateRules.states.indexOfFirst { it.code == selected }
  // Opens with the chosen state in view.
  val list = rememberLazyListState(initialFirstVisibleItemIndex = max(0, at - 2))
  Screen {
    Column(Modifier.fillMaxSize()) {
      BackBar(t.qState, onBack = onBack, backLabel = t.back)
      LazyColumn(
        modifier = Modifier.weight(1f).fillMaxWidth(),
        state = list,
        contentPadding = PaddingValues(horizontal = Space.screen, vertical = Space.sm),
        verticalArrangement = Arrangement.spacedBy(Space.xs),
      ) {
        item(key = "none") {
          ChoiceRow(t.noState, on = selected.isEmpty(), onClick = { pick("") })
        }
        items(CreateRules.states, key = { it.code }) { state ->
          ChoiceRow(state.name, on = selected == state.code, onClick = { pick(state.code) })
        }
      }
    }
  }
}
