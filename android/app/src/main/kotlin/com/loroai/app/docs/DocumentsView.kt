package com.loroai.app.docs

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.loroai.app.data.*
import com.loroai.app.kit.*
import kotlinx.coroutines.launch

// The Facturas tab: what's owed and what came in, then every invoice or estimate, newest first.

/**
 * @param model keep it in the tab's own state, so the list is still there when a document closes.
 * @param onOpen a row was tapped; the id of the document to show.
 * @param onCreate "make a new one" (the plus, and the button on the empty page).
 */
@Composable
fun DocumentsView(model: DocumentsModel, onOpen: (String) -> Unit, onCreate: () -> Unit) {
  val w = Words(model.lang)
  val scope = rememberCoroutineScope()
  var shown by remember { mutableStateOf(false) }
  var refreshing by remember { mutableStateOf(false) }
  val phase = model.phase
  // This side has nothing at all (not "nothing matches"): Loro offers to make the first one.
  val nothingYet = phase is LoadPhase.Ready && model.rows.isEmpty() && !model.filtered && !model.reloading

  LaunchedEffect(Unit) {
    shown = true
    model.load()
  }
  // Searching waits until typing pauses: each keystroke starts the wait again.
  LaunchedEffect(model.query) { model.search() }

  Screen {
    Column(Modifier.fillMaxSize()) {
      TopBar(w("Facturas", "Invoices")) {
        // Android has no pull-to-refresh here: a button asks the server again.
        LoroIconButton(
          LoroIcon.Refresh,
          label = w("Actualizar", "Refresh"),
          onClick = {
            scope.launch {
              refreshing = true
              try {
                model.refresh()
              } finally {
                refreshing = false
              }
            }
          },
          look = IconLook.Surface,
          enabled = phase is LoadPhase.Ready && !refreshing,
        )
        // Yellow marks the one main thing to do; on the empty page that is the button under Loro.
        LoroIconButton(
          LoroIcon.Add,
          label = w("Nueva factura o estimado", "New invoice or estimate"),
          onClick = onCreate,
          look = if (nothingYet) IconLook.Surface else IconLook.Sun,
        )
      }
      SegmentSwitch(
        options = listOf(DocKind.INVOICE to w("Facturas", "Invoices"), DocKind.ESTIMATE to w("Estimados", "Estimates")),
        selection = model.kind,
        onSelect = { next -> scope.launch { model.setKind(next) } },
        modifier = Modifier.padding(horizontal = Space.screen).padding(bottom = Space.xs),
      )
      when (phase) {
        is LoadPhase.Loading -> {
          Column(
            modifier = Modifier.weight(1f).fillMaxWidth().padding(horizontal = Space.screen).padding(top = Space.xs),
            verticalArrangement = Arrangement.spacedBy(Space.md),
          ) {
            TotalsCard(model.kind, model.totals, model.lang, placeholder = true, onFilter = {})
            LoadingNote(w("Buscando tus facturas…", "Getting your invoices…"))
          }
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
          DocumentsList(model, w, nothingYet, shown, onOpen, onCreate, Modifier.weight(1f))
        }
      }
    }
  }
}

@Composable
private fun DocumentsList(
  model: DocumentsModel,
  w: Words,
  nothingYet: Boolean,
  shown: Boolean,
  onOpen: (String) -> Unit,
  onCreate: () -> Unit,
  modifier: Modifier = Modifier,
) {
  val scope = rememberCoroutineScope()
  // Read here, so the list below is rebuilt whenever one of them changes.
  val kind = model.kind
  val filter = model.filter
  val query = model.query
  val rows = model.rows
  val totals = model.totals
  val searching = model.searching
  val filtered = model.filtered
  val accountEmpty = model.accountEmpty
  val reloading = model.reloading
  val loadingMore = model.loadingMore
  val hasMore = model.hasMore
  val moreError = model.moreError
  val page = model.page
  val lang = model.lang
  val setFilter: (String) -> Unit = { key -> scope.launch { model.setFilter(key) } }

  LazyColumn(
    modifier = modifier.fillMaxWidth(),
    contentPadding = PaddingValues(top = Space.xs, bottom = Space.xl),
    verticalArrangement = Arrangement.spacedBy(Space.sm),
  ) {
    // The numbers step aside while searching, and on an account with nothing in it yet.
    // (The three pieces above the rows have names, so the search box keeps the cursor when the
    // numbers step aside around it.)
    if (!searching && !(nothingYet && accountEmpty)) {
      item(key = "totals") {
        TotalsCard(kind, totals, lang, placeholder = false, onFilter = setFilter, modifier = Modifier.padding(horizontal = Space.screen).arrives(0, shown))
      }
    }
    if (!nothingYet) {
      item(key = "search") {
        SearchField(
          value = query,
          onValueChange = { model.query = it },
          placeholder = w("Buscar cliente, número o concepto", "Search client, number or item"),
          clearLabel = w("Borrar", "Clear"),
          modifier = Modifier.padding(horizontal = Space.screen).arrives(1, shown),
        )
      }
      item(key = "chips") {
        FilterChips(kind, filter, w, setFilter, Modifier.arrives(2, shown))
      }
    }
    if (rows.isEmpty()) {
      item {
        if (reloading) {
          LoadingNote(w("Buscando…", "Searching…"))
        } else if (filtered) {
          LoroNote(
            LoroMood.Curious, w("Nada coincide con estos filtros.", "Nothing matches these filters."),
            modifier = Modifier.padding(horizontal = Space.screen), small = true,
          )
        } else {
          val invoice = kind == DocKind.INVOICE
          LoroNote(
            LoroMood.Hello,
            if (accountEmpty) {
              w("Todavía no hay facturas ni estimados.", "No invoices or estimates yet.")
            } else if (invoice) {
              w("Todavía no hay facturas.", "No invoices yet.")
            } else {
              w("Todavía no hay estimados.", "No estimates yet.")
            },
            modifier = Modifier.padding(horizontal = Space.screen),
            detail = w("Dime el trabajo y te hago ${if (invoice) "la primera" else "el primero"}.", "Tell me the job and I'll make the first one."),
            actionTitle = if (invoice) w("Hacer una factura", "Make an invoice") else w("Hacer un estimado", "Make an estimate"),
            actionKind = ButtonKind.Primary,
            onAction = onCreate,
          )
        }
      }
    } else {
      itemsIndexed(rows) { index, row ->
        Pressable(
          onClick = { onOpen(row.id) },
          amount = 0.98f,
          modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = Space.screen)
            .alpha(if (reloading) 0.5f else 1f)
            .arrives(minOf(index, 8) + 3, shown),
        ) {
          DocRowView(row, w)
        }
      }
      if (hasMore && moreError == null) {
        // Reaching the end of the list asks for the next page.
        item {
          LaunchedEffect(page, rows.size, reloading) { model.loadMore() }
          Box(Modifier.fillMaxWidth().heightIn(min = Sizes.tap), contentAlignment = Alignment.Center) {
            if (loadingMore) LoroSpinner()
          }
        }
      }
    }
    if (moreError != null) {
      item {
        Column(
          modifier = Modifier.fillMaxWidth().padding(horizontal = Space.screen),
          horizontalAlignment = Alignment.CenterHorizontally,
          verticalArrangement = Arrangement.spacedBy(Space.xs),
        ) {
          NoticeLine(NoticeKind.Bad, moreError)
          LoroButton(
            w("Intentar otra vez", "Try again"),
            onClick = { scope.launch { if (model.hasMore) model.loadMore() else model.refresh() } },
            kind = ButtonKind.Quiet, size = ButtonSize.Compact, fill = false,
          )
        }
      }
    }
  }
}

/** The filter chips, in a row that scrolls sideways. The chosen one is always in view. */
@Composable
private fun FilterChips(kind: DocKind, filter: String, w: Words, onFilter: (String) -> Unit, modifier: Modifier = Modifier) {
  val filters = DocsLogic.filters(kind, w)
  val state = rememberLazyListState()
  val index = filters.indexOfFirst { it.key == filter }
  // Also when the filter was set from the numbers above.
  LaunchedEffect(kind, filter) {
    if (index >= 0) state.animateScrollToItem(index)
  }
  LazyRow(
    modifier = modifier.fillMaxWidth(),
    state = state,
    contentPadding = PaddingValues(horizontal = Space.screen),
    horizontalArrangement = Arrangement.spacedBy(Space.xs),
  ) {
    items(filters) { f ->
      Chip(f.label, onClick = { onFilter(f.key) }, on = filter == f.key)
    }
  }
}

// MARK: The numbers at the top

@Composable
internal fun TotalsCard(kind: DocKind, totals: DocList.Totals, lang: Lang, placeholder: Boolean, onFilter: (String) -> Unit, modifier: Modifier = Modifier) {
  val w = Words(lang)
  val compact = LocalCompact.current
  val haptics = rememberHaptics()
  Card(modifier = modifier, tone = CardTone.Forest, padding = 0.dp) {
    Row(
      modifier = Modifier.fillMaxWidth().padding(horizontal = Space.card, vertical = if (compact) Space.sm else Space.card),
      verticalAlignment = Alignment.Top,
      horizontalArrangement = Arrangement.spacedBy(Space.sm),
    ) {
      if (kind == DocKind.INVOICE) {
        TotalNumber(w("Por cobrar", "To collect"), totals.owed.cents, lang, placeholder) { onFilter("sent") }
        TotalNumber(w("Cobrado · este mes", "Collected · this month"), totals.collected.cents, lang, placeholder) { onFilter("paid") }
      } else {
        TotalNumber(w("Esperando respuesta", "Awaiting an answer"), totals.estimatesOpen.cents, lang, placeholder) { onFilter("sent") }
        TotalNumber(w("Aceptados · este mes", "Accepted · this month"), totals.estimatesAccepted.cents, lang, placeholder) { onFilter("accepted") }
      }
    }
    if (kind == DocKind.INVOICE && !placeholder && totals.overdue.cents > 0) {
      val amount = Money.format(totals.overdue.cents, lang, whole = true)
      val label = w("Vencido", "Overdue")
      Box(Modifier.fillMaxWidth().height(1.dp).background(Palette.onForest.copy(alpha = 0.14f)))
      Pressable(
        onClick = {
          haptics.select()
          onFilter("overdue")
        },
        amount = 0.98f,
        tapFeel = false,
        modifier = Modifier.fillMaxWidth(),
      ) {
        Row(
          modifier = Modifier.fillMaxWidth().heightIn(min = Sizes.tap).padding(horizontal = Space.card),
          verticalAlignment = Alignment.CenterVertically,
          horizontalArrangement = Arrangement.spacedBy(Space.xs),
        ) {
          LoroGlyph(LoroIcon.Error, tint = Palette.sun, size = 16.dp)
          LoroText(label, TypeStyle.Caption, Palette.onForestMuted, weight = FontWeight.SemiBold)
          LoroText(amount, TypeStyle.BodyStrong, Palette.onForest, maxLines = 1)
          Spacer(Modifier.weight(1f))
          LoroText(w("Ver", "See"), TypeStyle.Caption, Palette.sun, weight = FontWeight.Bold)
          LoroGlyph(LoroIcon.ChevronRight, tint = Palette.sun, size = 14.dp)
        }
      }
    }
  }
}

/** One of the two numbers: a small label and the amount, big. Tapping it sets the matching filter. */
@Composable
private fun RowScope.TotalNumber(label: String, cents: Int, lang: Lang, placeholder: Boolean, onTap: () -> Unit) {
  val haptics = rememberHaptics()
  Pressable(
    onClick = {
      haptics.select()
      onTap()
    },
    enabled = !placeholder,
    amount = 0.98f,
    tapFeel = false,
    alignment = Alignment.CenterStart,
    modifier = Modifier.weight(1f).heightIn(min = Sizes.tap),
  ) {
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Space.xxs)) {
      LoroText(label, TypeStyle.Caption, Palette.onForestMuted, maxLines = 1, shrink = true)
      LoroText(if (placeholder) "—" else Money.format(cents, lang, whole = true), TypeStyle.Figure, Palette.onForest, maxLines = 1, shrink = true)
    }
  }
}

// MARK: One row

@Composable
internal fun DocRowView(row: DocRow, w: Words, modifier: Modifier = Modifier) {
  val shape = RoundedCornerShape(Radius.lg)
  Column(
    modifier = modifier
      .fillMaxWidth()
      .heightIn(min = Sizes.tap)
      .background(Palette.surface, shape)
      .border(1.dp, Palette.line.copy(alpha = 0.7f), shape)
      .padding(horizontal = Space.card, vertical = Space.sm),
    verticalArrangement = Arrangement.spacedBy(Space.xxs),
  ) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.sm)) {
      LoroText(
        if (row.customer.isEmpty()) w("Sin nombre", "No name") else row.customer,
        TypeStyle.BodyStrong, modifier = Modifier.weight(1f), maxLines = 1,
      )
      // The amount is never cut: the name gives way.
      LoroText(Money.format(row.totalCents, w.lang), TypeStyle.BodyStrong, maxLines = 1)
    }
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.xs)) {
      LoroText("${row.number} · ${Dates.short(row.issueDate, w.lang)}", TypeStyle.Caption, Palette.muted, maxLines = 1)
      if (row.viewCount > 0) {
        val opened = w(
          if (row.viewCount == 1) "Abierta 1 vez" else "Abierta ${row.viewCount} veces",
          if (row.viewCount == 1) "Opened once" else "Opened ${row.viewCount} times",
        )
        Row(
          modifier = Modifier.clearAndSetSemantics { contentDescription = opened },
          verticalAlignment = Alignment.CenterVertically,
          horizontalArrangement = Arrangement.spacedBy(3.dp),
        ) {
          LoroGlyph(LoroIcon.Eye, tint = Palette.green, size = 14.dp)
          LoroText("${row.viewCount}", TypeStyle.Caption, Palette.green, maxLines = 1)
        }
      }
      Spacer(Modifier.weight(1f))
      // Loro will send it by itself at a time he chose.
      if (row.scheduledSendAt != null && (row.status == DocStatus.DRAFT || row.status == DocStatus.SENT)) {
        StatusPill(if (row.kind == DocKind.INVOICE) w("Programada", "Scheduled") else w("Programado", "Scheduled"), PillTone.Wait)
      }
      StatusPill(DocsLogic.statusLabel(row.kind, row.status, w, row.overdue), DocsLogic.statusTone(row.kind, row.status, row.overdue))
    }
    if (row.summary.isNotEmpty()) {
      LoroText(row.summary, TypeStyle.Support, Palette.muted, maxLines = 1)
    }
  }
}
