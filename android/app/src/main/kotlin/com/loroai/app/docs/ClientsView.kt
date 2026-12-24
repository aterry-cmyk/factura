package com.loroai.app.docs

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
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
import androidx.compose.ui.unit.dp
import com.loroai.app.data.*
import com.loroai.app.kit.*
import kotlinx.coroutines.launch

// Every client, with what they owe or have paid. A client's own page is still a web page.

/**
 * @param onOpenWeb a client was tapped: the web path of their page, "/clients/<id>".
 * @param onCreate "make an invoice" from the empty page.
 */
@Composable
fun ClientsView(model: ClientsModel, onBack: () -> Unit, onOpenWeb: (String) -> Unit, onCreate: () -> Unit) {
  val w = Words(model.lang)
  val scope = rememberCoroutineScope()
  var shown by remember { mutableStateOf(false) }
  var refreshing by remember { mutableStateOf(false) }
  val phase = model.phase

  LaunchedEffect(Unit) {
    shown = true
    model.load()
  }
  BackHandler { onBack() }

  Screen {
    Column(Modifier.fillMaxSize()) {
      BackBar(w("Clientes", "Clients"), onBack = onBack, backLabel = w("Atrás", "Back")) {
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
          LoadingNote(w("Buscando tus clientes…", "Getting your clients…"))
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
          // Read here, so the list below is rebuilt whenever one of them changes.
          val all = model.clients
          val query = model.query
          val found = model.shown
          LazyColumn(
            modifier = Modifier.weight(1f).fillMaxWidth(),
            contentPadding = PaddingValues(start = Space.screen, end = Space.screen, top = Space.xs, bottom = Space.xl),
            verticalArrangement = Arrangement.spacedBy(Space.sm),
          ) {
            if (all.isEmpty()) {
              item {
                LoroNote(
                  LoroMood.Hello,
                  w("Todavía no hay clientes.", "No clients yet."),
                  detail = w(
                    "Aparecen aquí en cuanto haces una factura, un estimado o un proyecto para alguien.",
                    "They appear here as soon as you make an invoice, an estimate or a project for someone.",
                  ),
                  actionTitle = w("Hacer una factura", "Make an invoice"),
                  actionKind = ButtonKind.Primary,
                  onAction = onCreate,
                )
              }
            } else {
              item {
                SearchField(
                  value = query,
                  onValueChange = { model.query = it },
                  placeholder = w("Buscar cliente", "Search clients"),
                  clearLabel = w("Borrar", "Clear"),
                  modifier = Modifier.arrives(0, shown),
                )
              }
              if (found.isEmpty()) {
                item {
                  val typed = query.trim()
                  LoroNote(
                    LoroMood.Curious,
                    w("Ningún cliente coincide con «${typed}».", "No client matches “${typed}”."),
                    small = true,
                  )
                }
              } else {
                itemsIndexed(found) { index, client ->
                  Pressable(
                    onClick = { onOpenWeb("/clients/${client.id}") },
                    amount = 0.98f,
                    modifier = Modifier.fillMaxWidth().arrives(minOf(index, 8) + 1, shown),
                  ) {
                    ClientRow(client, w)
                  }
                }
              }
            }
          }
        }
      }
    }
  }
}

@Composable
internal fun ClientRow(client: ClientCard, w: Words, modifier: Modifier = Modifier) {
  val owes = client.owedCents > 0
  val money = if (owes) client.owedCents else client.paidCents
  val phone = Phone.pretty(client.phone)
  val counts = DocsLogic.clientCounts(client.projects, client.documents, w)
  val shape = RoundedCornerShape(Radius.lg)
  Row(
    modifier = modifier
      .fillMaxWidth()
      .heightIn(min = 56.dp)
      .background(Palette.surface, shape)
      .border(1.dp, Palette.line.copy(alpha = 0.7f), shape)
      .padding(horizontal = Space.card, vertical = Space.sm),
    verticalAlignment = Alignment.Top,
    horizontalArrangement = Arrangement.spacedBy(Space.sm),
  ) {
    InitialsBadge(client.name, diameter = 40.dp)
    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(Space.xxs)) {
      // The name shares its line only with the amount, which is never cut.
      Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(Space.sm)) {
        LoroText(
          if (client.company.isEmpty()) client.name else "${client.name} · ${client.company}",
          TypeStyle.BodyStrong, modifier = Modifier.weight(1f), maxLines = 2,
        )
        if (money > 0) LoroText(Money.format(money, w.lang, whole = true), TypeStyle.BodyStrong, maxLines = 1)
      }
      // Under the name: the phone (or, without one, the counts) beside the pill; then the counts.
      val second = if (phone.isEmpty()) counts else phone
      if (second.isNotEmpty() || money > 0) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.xs)) {
          LoroText(second, TypeStyle.Caption, Palette.muted, modifier = Modifier.weight(1f), maxLines = if (phone.isEmpty()) 2 else 1)
          if (money > 0) {
            StatusPill(if (owes) w("Debe", "Owes") else w("Pagado", "Paid"), if (owes) PillTone.Wait else PillTone.Good)
          }
        }
      }
      if (phone.isNotEmpty() && counts.isNotEmpty()) {
        LoroText(counts, TypeStyle.Caption, Palette.muted, maxLines = 2)
      }
    }
  }
}
