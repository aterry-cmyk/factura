package com.loroai.app.docs

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import com.loroai.app.data.*
import com.loroai.app.kit.*
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

// "Mis precios": what he charges for one unit of each job. Loro uses these before guessing a
// price. He can tell Loro his prices in a sentence, fill in a number beside a common job, or add
// a line by hand; nothing is saved until Guardar.

@Composable
fun MyPricesView(model: MyPricesModel, onBack: () -> Unit) {
  val lang = model.lang
  val w = Words(lang)
  val scope = rememberCoroutineScope()
  val haptics = rememberHaptics()
  var shown by remember { mutableStateOf(false) }
  var asking by remember { mutableStateOf<String?>(null) }
  var refreshing by remember { mutableStateOf(false) }
  val phase = model.phase
  // Nothing saved yet: Loro says so, and the common jobs come first.
  val empty = model.lines.none { !it.isNew }

  LaunchedEffect(Unit) {
    shown = true
    model.load()
  }
  // "Guardado" says its piece and leaves; a problem stays.
  LaunchedEffect(model.notice) {
    val n = model.notice
    if (n != null && n.ok) {
      delay(model.noticeMs)
      model.dismiss(n)
    }
  }
  BackHandler { onBack() }

  // Removing a saved line asks first; one that was never saved just goes.
  fun removeLine(id: String) {
    if (model.asksBeforeRemoving(id)) {
      asking = id
    } else {
      scope.launch { if (model.remove(id)) haptics.select() else haptics.error() }
    }
  }

  fun read() {
    scope.launch {
      if (model.read()) haptics.select() else if (model.readError != null) haptics.error()
    }
  }

  Screen {
    Column(Modifier.fillMaxSize()) {
      BackBar(w("Mis precios", "My prices"), onBack = onBack, backLabel = w("Atrás", "Back")) {
        // Android has no pull-to-refresh here: a button asks the server again.
        LoroIconButton(
          LoroIcon.Refresh,
          label = w("Actualizar", "Refresh"),
          onClick = {
            scope.launch {
              refreshing = true
              try {
                model.load()
              } finally {
                refreshing = false
              }
            }
          },
          look = IconLook.Plain,
          enabled = phase is LoadPhase.Ready && !refreshing,
        )
      }
      when (phase) {
        is LoadPhase.Loading -> {
          PricesIntro(w, Modifier.padding(horizontal = Space.screen))
          LoadingNote(w("Buscando tus precios…", "Getting your prices…"))
        }
        is LoadPhase.Failed -> {
          Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = Space.screen)) {
            LoroNote(
              LoroMood.Sorry, phase.sentence,
              actionTitle = w("Intentar otra vez", "Try again"),
              onAction = { scope.launch { model.retry() } },
            )
          }
        }
        is LoadPhase.Ready -> {
          Column(
            modifier = Modifier
              .weight(1f)
              .fillMaxWidth()
              .verticalScroll(rememberScrollState())
              .padding(horizontal = Space.screen)
              .padding(top = Space.xxs, bottom = Space.xl),
            verticalArrangement = Arrangement.spacedBy(Space.lg),
          ) {
            PricesIntro(w, Modifier.arrives(0, shown))
            if (empty) {
              LoroNote(
                LoroMood.Hello, w("Todavía no tienes precios.", "You don't have prices yet."),
                modifier = Modifier.arrives(1, shown),
                detail = w("Agrega los tuyos y Loro los usa.", "Add yours and Loro uses them."),
                small = true,
              )
              CommonJobs(model, Modifier.arrives(2, shown))
              TellLoroBox(
                w = w, text = model.text, onTextChange = { model.text = it },
                reading = model.reading, canRead = model.canRead, error = model.readError,
                onRead = { read() }, modifier = Modifier.arrives(3, shown), badge = false,
              )
              PriceGroups(model, shown, onRemove = { id -> removeLine(id) })
              AddPriceButton(w, onAdd = { model.add() })
            } else {
              TellLoroBox(
                w = w, text = model.text, onTextChange = { model.text = it },
                reading = model.reading, canRead = model.canRead, error = model.readError,
                onRead = { read() }, modifier = Modifier.arrives(1, shown), badge = true,
              )
              PriceGroups(model, shown, onRemove = { id -> removeLine(id) })
              AddPriceButton(w, onAdd = { model.add() })
              CommonJobs(model)
            }
            // Once any guide is on screen: what it is, and what it isn't.
            if (model.showsGuideCaution) {
              LoroText(GuideLogic.caution(w), TypeStyle.Caption, Palette.muted, modifier = Modifier.fillMaxWidth().padding(horizontal = Space.xxs))
            }
          }
          // The button
          Hairline()
          Column(
            modifier = Modifier
              .fillMaxWidth()
              .background(Palette.page)
              .padding(horizontal = Space.screen)
              .padding(top = Space.xs, bottom = Space.sm),
            verticalArrangement = Arrangement.spacedBy(Space.xs),
          ) {
            val guideNote = model.guideNote
            if (guideNote != null) NoticeLine(NoticeKind.Bad, guideNote)
            val notice = model.notice
            if (notice != null) NoticeLine(if (notice.ok) NoticeKind.Ok else NoticeKind.Bad, notice.text)
            LoroButton(
              if (model.saving) w("Guardando…", "Saving…") else w("Guardar", "Save"),
              onClick = { scope.launch { if (model.save()) haptics.success() else haptics.error() } },
              busy = model.saving,
              enabled = model.canSave || model.saving,
            )
          }
        }
      }
    }
  }

  val removing = asking
  if (removing != null) {
    ConfirmDialog(
      title = w("¿Quitar este precio?", "Remove this price?"),
      message = w("Loro deja de usarlo cuando hagas una factura.", "Loro stops using it when you make an invoice."),
      confirm = w("Quitar", "Remove"),
      cancel = w("Cancelar", "Cancel"),
      onConfirm = {
        asking = null
        scope.launch { if (model.remove(removing)) haptics.select() else haptics.error() }
      },
      onDismiss = { asking = null },
    )
  }
}

/** The one quiet line under the title. */
@Composable
private fun PricesIntro(w: Words, modifier: Modifier = Modifier) {
  LoroText(
    w("Lo que tú cobras. Loro usa estos precios cuando no dices uno.", "What you charge. Loro uses these prices when you don't say one."),
    TypeStyle.Support, Palette.muted, modifier = modifier.fillMaxWidth(),
  )
}

/** His list: the ones not saved yet, then a group per trade. */
@Composable
private fun PriceGroups(model: MyPricesModel, shown: Boolean, onRemove: (String) -> Unit) {
  val lang = model.lang
  model.groups.forEachIndexed { index, group ->
    Column(Modifier.fillMaxWidth().arrives(minOf(index, 6) + 2, shown), verticalArrangement = Arrangement.spacedBy(Space.xs)) {
      SectionLabel(group.title)
      GuideAsk(model, group.id)
      RowGroup(group.lines) { line ->
        // Each line keeps its own place in memory, so the open editor keeps the cursor when
        // another line comes or goes.
        key(line.id) {
         Column(Modifier.fillMaxWidth()) {
          if (model.editing == line.id) {
            PriceEditor(
              line = line,
              onChange = { changed -> model.setLine(line.id) { changed } },
              lang = lang,
              missing = model.missing(line),
              removing = model.removing == line.id,
              onRemove = { onRemove(line.id) },
              onDone = { model.closeEditor() },
            )
          } else {
            PriceRow(line, lang, model.missing(line), onOpen = { model.edit(line.id) })
          }
          val guide = model.guideFor(line.id, line.description, line.unit)
          if (guide != null) {
            GuideBlock(
              view = guide, lang = lang,
              range = { g -> GuideLogic.range(g, line.unit, model.guideState, lang) },
              // His own list is on this very screen: only an earlier charge is worth saying.
              detail = { v -> GuideLogic.detail(v.guide.note, v.yours?.takeIf { it.fromPast }, lang) },
              none = GuideLogic.noneForUnit(Words(lang)),
              priceCents = PricesLogic.shownCents(line),
              onUse = { cents -> model.useGuide(line.id, cents) },
              modifier = Modifier.padding(horizontal = Space.md).padding(bottom = Space.sm),
            )
          }
         }
        }
      }
    }
  }
}

/** "✦ Guía de precios de Loro" for one group: asks what is typical for its jobs. */
@Composable
private fun GuideAsk(model: MyPricesModel, group: String) {
  if (!model.offersGuide(group)) return
  val scope = rememberCoroutineScope()
  val haptics = rememberHaptics()
  LoroButton(
    GuideLogic.groupButton(Words(model.lang)),
    onClick = { scope.launch { if (model.askGuide(group)) haptics.select() else haptics.error() } },
    kind = ButtonKind.Quiet, size = ButtonSize.Compact, fill = false,
    busy = model.guideBusy(group), enabled = model.canAskGuide(group),
  )
}

@Composable
private fun AddPriceButton(w: Words, onAdd: () -> Unit) {
  LoroButton(w("Agregar un precio", "Add a price"), onClick = onAdd, kind = ButtonKind.Quiet, size = ButtonSize.Regular, icon = LoroIcon.Add)
}

/** "Trabajos comunes": jobs for his trades with the unit already there and the price to fill in. */
@Composable
private fun CommonJobs(model: MyPricesModel, modifier: Modifier = Modifier) {
  val open = model.openStarters
  if (open.isEmpty()) return
  val w = Words(model.lang)
  Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Space.xs)) {
    SectionLabel(w("Trabajos comunes", "Common jobs"))
    LoroText(
      w("Pon solo el precio. Los que llenes se guardan con tu lista.", "Just add the price. The ones you fill in are saved with your list."),
      TypeStyle.Caption, Palette.muted, modifier = Modifier.padding(horizontal = Space.xxs),
    )
    GuideAsk(model, MyPricesModel.COMMON)
    RowGroup(open) { starter ->
      Column(Modifier.fillMaxWidth()) {
        StarterRow(
          starter = starter,
          lang = model.lang,
          price = model.starterPrices[starter.key] ?: "",
          onPrice = { model.setStarterPrice(starter.key, it) },
          problem = model.starterProblem(starter),
        )
        val row = MyPricesModel.starterRow(starter.key)
        val guide = model.guideFor(row, starter.description, starter.unit)
        if (guide != null) {
          GuideBlock(
            view = guide, lang = model.lang,
            range = { g -> GuideLogic.range(g, starter.unit, model.guideState, model.lang) },
            detail = { v -> GuideLogic.detail(v.guide.note, v.yours?.takeIf { it.fromPast }, model.lang) },
            none = GuideLogic.noneForUnit(w),
            priceCents = PricesLogic.cents(model.starterPrices[starter.key] ?: ""),
            onUse = { cents -> model.useGuide(row, cents) },
            modifier = Modifier.padding(horizontal = Space.md).padding(bottom = Space.sm),
          )
        }
      }
    }
  }
}
