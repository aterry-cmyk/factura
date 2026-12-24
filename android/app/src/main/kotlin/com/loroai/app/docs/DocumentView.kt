package com.loroai.app.docs

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.loroai.app.data.*
import com.loroai.app.kit.*
import java.io.File
import java.time.Instant
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

// One invoice or estimate: whether the client has seen it, the document itself, the one thing to
// do next, the quieter things, and its history.

/**
 * @param onBack leave this page.
 * @param onOpen show another document (the invoice just made from this estimate).
 * @param onOpenWeb open one of Loro's web pages (the project of an accepted estimate).
 */
@Suppress("DEPRECATION")
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DocumentView(model: DocumentModel, onBack: () -> Unit, onOpen: (String) -> Unit, onOpenWeb: (String) -> Unit) {
  val w = Words(model.lang)
  val scope = rememberCoroutineScope()
  val haptics = rememberHaptics()
  val context = LocalContext.current
  val clipboard = LocalClipboardManager.current
  var confirmVoid by remember { mutableStateOf(false) }
  var refreshing by remember { mutableStateOf(false) }
  val phase = model.phase
  val detail = model.detail
  val doc = detail?.doc
  // "Now", for the lines that count time ("hace 3 h"): taken again whenever the document is read again.
  val now = remember(detail) { Instant.now() }

  LaunchedEffect(Unit) { model.load() }
  // Good news says its piece and leaves; a problem stays until the next thing is tried.
  LaunchedEffect(model.notice) {
    val n = model.notice
    if (n != null && n.kind == DocumentModel.Notice.Kind.OK) {
      delay(4000)
      if (model.notice == n) model.notice = null
    }
  }
  BackHandler { onBack() }

  val feel: (Boolean) -> Unit = { ok -> if (ok) haptics.success() else haptics.error() }

  // What each button does. (A plain function, not a composable: it only starts things.)
  fun act(action: DocsLogic.Action) {
    val d = model.detail ?: return
    when (action) {
      DocsLogic.Action.SEND, DocsLogic.Action.RESEND -> {
        model.notice = null
        model.showSend = true
      }
      DocsLogic.Action.MARK_PAID, DocsLogic.Action.MARK_UNPAID, DocsLogic.Action.MARK_ACCEPTED -> {
        scope.launch { feel(model.perform(action)) }
      }
      DocsLogic.Action.VOID -> {
        confirmVoid = true
      }
      DocsLogic.Action.CONVERT -> {
        scope.launch {
          val id = model.convert()
          if (id != null) {
            haptics.success()
            onOpen(id)
          } else {
            haptics.error()
          }
        }
      }
      DocsLogic.Action.EDIT -> {
        // Changing a draft happens in the creator, which this page has no way into yet: the row isn't shown.
      }
      DocsLogic.Action.COPY_LINK -> {
        scope.launch {
          val link = model.linkToShare()
          if (link != null) {
            clipboard.setText(AnnotatedString(link))
            model.linkCopied()
            haptics.success()
          } else if (model.notice?.kind == DocumentModel.Notice.Kind.BAD) {
            haptics.error()
          }
        }
      }
      DocsLogic.Action.SHARE_LINK -> {
        if (!DocsIntents.shareText(context, d.publicUrl, DocsLogic.title(action, d.doc.kind, w))) model.couldNotOpen()
      }
      DocsLogic.Action.VIEW_AS_CLIENT -> {
        if (!DocsIntents.openLink(context, d.publicUrl)) model.couldNotOpen()
      }
      DocsLogic.Action.PDF -> {
        scope.launch {
          var saved: File? = null
          val ok = model.downloadPdf { name, bytes ->
            saved = withContext(Dispatchers.IO) { DocsIntents.writeShared(context, name, bytes) }
          }
          val file = saved
          if (ok && file != null) {
            if (!DocsIntents.openPdf(context, file, DocsLogic.title(action, d.doc.kind, w))) model.couldNotOpen()
          } else if (!ok) {
            haptics.error()
          }
        }
      }
    }
  }

  val openOwnWhatsApp: () -> Unit = {
    val link = model.detail?.whatsappShare ?: ""
    if (DocsIntents.openLink(context, link)) {
      model.openedOwnWhatsApp()
    } else {
      model.showSend = false
      model.couldNotOpen()
    }
  }

  val title = if (doc == null) {
    w("Documento", "Document")
  } else {
    "${if (doc.kind == DocKind.INVOICE) w("Factura", "Invoice") else w("Estimado", "Estimate")} ${doc.number}"
  }

  Screen {
    Column(Modifier.fillMaxSize()) {
      BackBar(title, onBack = onBack, backLabel = w("Atrás", "Back")) {
        if (doc != null) {
          val overdue = DocsLogic.isOverdue(doc.kind, doc.status, doc.dueDate, DocsLogic.todayIso(now))
          StatusPill(DocsLogic.statusLabel(doc.kind, doc.status, w, overdue), DocsLogic.statusTone(doc.kind, doc.status, overdue))
        }
        // Android has no pull-to-refresh here: a button reads the document again.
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
          LoadingNote(w("Abriendo…", "Opening…"))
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
          if (detail != null) {
            val plan = model.plan
            Column(
              modifier = Modifier
                .weight(1f)
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = Space.screen)
                .padding(top = Space.xs, bottom = Space.xl),
              verticalArrangement = Arrangement.spacedBy(Space.md),
            ) {
              DocHero(detail, w, now)
              AnimatedVisibility(visible = model.askShared && detail.doc.status == DocStatus.DRAFT, enter = Motion.riseIn(), exit = Motion.riseOut()) {
                SharedQuestion(
                  kind = detail.doc.kind,
                  w = w,
                  busy = model.busy == DocsLogic.Action.SEND,
                  onYes = { scope.launch { feel(model.confirmShared()) } },
                  onNo = { model.askShared = false },
                )
              }
              if (detail.doc.kind == DocKind.ESTIMATE && detail.doc.status == DocStatus.ACCEPTED) {
                ProjectOffer(detail, w, onOpenWeb)
              }
              DocPaper(detail)
              val strong = plan.strong
              if (strong != null) {
                LoroButton(
                  DocsLogic.title(strong, detail.doc.kind, w),
                  onClick = { act(strong) },
                  kind = ButtonKind.Strong, size = ButtonSize.Regular,
                  busy = model.busy == strong, enabled = !model.working || model.busy == strong,
                )
              }
              // "Editar" opens the creator on the iPhone; this page has no way into it yet, so it isn't offered.
              val quiet = plan.quiet.filter { it != DocsLogic.Action.EDIT }
              if (quiet.isNotEmpty()) {
                RowGroup(quiet) { a ->
                  NavRow(
                    icon = actionIcon(a),
                    title = DocsLogic.title(a, detail.doc.kind, w),
                    onClick = { act(a) },
                    tint = if (a == DocsLogic.Action.MARK_PAID || a == DocsLogic.Action.MARK_ACCEPTED) TileTint.Green else TileTint.Neutral,
                    busy = model.busy == a,
                    chevron = false,
                    enabled = !model.working,
                  )
                }
              }
              val danger = plan.danger
              if (danger != null) {
                LoroButton(
                  DocsLogic.title(danger, detail.doc.kind, w),
                  onClick = { act(danger) },
                  kind = ButtonKind.Danger, size = ButtonSize.Regular,
                  busy = model.busy == danger, enabled = !model.working || model.busy == danger,
                )
              }
              History(detail, model.lang, now)
            }
            // What just happened, and the one main thing to do next.
            val primary = plan.primary
            val notice = model.notice
            if (primary != null || notice != null) {
              Column(
                modifier = Modifier
                  .fillMaxWidth()
                  .background(Palette.page)
                  .padding(horizontal = Space.screen)
                  .padding(top = Space.xs, bottom = Space.sm),
                verticalArrangement = Arrangement.spacedBy(Space.xs),
              ) {
                if (notice != null) NoticeLine(noticeKind(notice.kind), notice.text)
                if (primary != null) {
                  LoroButton(
                    DocsLogic.title(primary, detail.doc.kind, w),
                    onClick = { act(primary) },
                    busy = model.busy == primary, enabled = !model.working || model.busy == primary,
                  )
                }
              }
            }
          }
        }
      }
    }
  }

  if (model.showSend) {
    ModalBottomSheet(onDismissRequest = { model.showSend = false }, containerColor = Palette.page) {
      SendSheet(
        model = model,
        onSend = { way -> scope.launch { feel(model.send(way)) } },
        onOwnWhatsApp = openOwnWhatsApp,
      )
    }
  }

  if (confirmVoid) {
    val question = if (doc == null) {
      w("¿Anular?", "Void?")
    } else if (doc.kind == DocKind.INVOICE) {
      w("¿Anular la factura ${doc.number}?", "Void invoice ${doc.number}?")
    } else {
      w("¿Anular el estimado ${doc.number}?", "Void estimate ${doc.number}?")
    }
    ConfirmDialog(
      title = question,
      message = w("No se puede deshacer.", "This can't be undone."),
      confirm = w("Anular", "Void"),
      cancel = w("No, dejarla", "No, keep it"),
      onConfirm = {
        confirmVoid = false
        scope.launch { feel(model.perform(DocsLogic.Action.VOID)) }
      },
      onDismiss = { confirmVoid = false },
    )
  }
}

private fun noticeKind(kind: DocumentModel.Notice.Kind): NoticeKind = when (kind) {
  DocumentModel.Notice.Kind.OK -> NoticeKind.Ok
  DocumentModel.Notice.Kind.WARN -> NoticeKind.Warn
  DocumentModel.Notice.Kind.BAD -> NoticeKind.Bad
}

private fun actionIcon(a: DocsLogic.Action): ImageVector = when (a) {
  DocsLogic.Action.SEND, DocsLogic.Action.RESEND -> LoroIcon.Send
  DocsLogic.Action.MARK_PAID, DocsLogic.Action.MARK_ACCEPTED -> LoroIcon.CheckCircle
  DocsLogic.Action.MARK_UNPAID -> LoroIcon.Undo
  DocsLogic.Action.CONVERT -> LoroIcon.Receipt
  DocsLogic.Action.EDIT -> LoroIcon.Edit
  DocsLogic.Action.SHARE_LINK -> LoroIcon.Share
  DocsLogic.Action.COPY_LINK -> LoroIcon.Link
  DocsLogic.Action.VIEW_AS_CLIENT -> LoroIcon.Eye
  DocsLogic.Action.PDF -> LoroIcon.Pdf
  DocsLogic.Action.VOID -> LoroIcon.Block
}

// MARK: Pieces

/** His own WhatsApp was opened for a draft: did it go out? */
@Composable
private fun SharedQuestion(kind: DocKind, w: Words, busy: Boolean, onYes: () -> Unit, onNo: () -> Unit) {
  val invoice = kind == DocKind.INVOICE
  Card(tone = CardTone.Sun) {
    Column(verticalArrangement = Arrangement.spacedBy(Space.sm)) {
      LoroText(w(if (invoice) "¿Ya se la mandaste?" else "¿Ya se lo mandaste?", "Did you send it?"), TypeStyle.BodyStrong)
      // Side by side when there's room; one under the other on a narrow phone, never cut.
      Flow(spacing = Space.xs, lineSpacing = 0.dp) {
        LoroButton(
          w(if (invoice) "Sí, marcar como enviada" else "Sí, marcar como enviado", "Yes, mark it sent"),
          onClick = onYes, kind = ButtonKind.Strong, size = ButtonSize.Compact, fill = false, busy = busy,
        )
        LoroButton(w("Todavía no", "Not yet"), onClick = onNo, kind = ButtonKind.Quiet, size = ButtonSize.Compact, fill = false)
      }
    }
  }
}

/** An accepted estimate can become a project (a web page for now), or already is one. */
@Composable
private fun ProjectOffer(detail: DocDetail, w: Words, open: (String) -> Unit) {
  val project = detail.projectId
  Card(tone = CardTone.Sun) {
    Column(verticalArrangement = Arrangement.spacedBy(Space.sm)) {
      if (project != null) {
        LoroText(w("Este estimado ya es un proyecto.", "This estimate is already a project."), TypeStyle.Support)
        LoroButton(w("Ver el proyecto", "View the project"), onClick = { open("/projects/$project") }, kind = ButtonKind.Quiet, size = ButtonSize.Compact, fill = false)
      } else {
        LoroText(
          w(
            "Aceptado. Conviértelo en un proyecto para cobrarlo por hitos y mandar fotos del avance.",
            "Accepted. Turn it into a project to invoice it by milestones and send progress photos.",
          ),
          TypeStyle.Support,
        )
        LoroButton(w("Crear proyecto", "Create project"), onClick = { open("/projects/new?from=${detail.doc.id}") }, kind = ButtonKind.Quiet, size = ButtonSize.Compact, fill = false)
      }
    }
  }
}

@Composable
private fun History(detail: DocDetail, lang: Lang, now: Instant) {
  if (detail.events.isEmpty()) return
  val w = Words(lang)
  Column(Modifier.fillMaxWidth().padding(top = Space.xs), verticalArrangement = Arrangement.spacedBy(Space.xs)) {
    SectionLabel(w("Historial", "History"))
    Card(padding = 0.dp) {
      detail.events.forEachIndexed { index, event ->
        if (index > 0) Rule(Modifier.padding(start = Space.card))
        Row(
          modifier = Modifier.fillMaxWidth().padding(horizontal = Space.card, vertical = Space.sm),
          verticalAlignment = Alignment.CenterVertically,
          horizontalArrangement = Arrangement.spacedBy(Space.sm),
        ) {
          LoroText(event.text, TypeStyle.Support, modifier = Modifier.weight(1f))
          LoroText(Dates.ago(event.at, lang, now), TypeStyle.Caption, Palette.muted, maxLines = 1)
        }
      }
    }
  }
}

/** A hairline inside a card. */
@Composable
private fun Rule(modifier: Modifier = Modifier, color: Color = Palette.line.copy(alpha = 0.7f)) {
  Box(modifier.fillMaxWidth().height(1.dp).background(color))
}

// MARK: Who, how much, and where it stands

/**
 * The top of a document's page: the client, the amount that matters today, when it's due or
 * when it was paid, and whether the client has opened it.
 */
@Composable
internal fun DocHero(detail: DocDetail, w: Words, now: Instant, modifier: Modifier = Modifier) {
  val doc = detail.doc
  val today = DocsLogic.todayIso(now)
  val overdue = DocsLogic.isOverdue(doc.kind, doc.status, doc.dueDate, today)
  val late = if (doc.kind == DocKind.INVOICE && doc.status == DocStatus.SENT) detail.lateFeeCents else 0
  val views = doc.viewCount ?: 0
  val seen = DocsLogic.seenLine(doc.customer.name, doc.kind, doc.status, views, doc.lastViewedAt, w, now)
  val opened = DocsLogic.hasBeenSeen(views)
  val happy = doc.status == DocStatus.PAID || doc.status == DocStatus.ACCEPTED
  val headline = DocsLogic.headlineCents(doc.kind, doc.status, doc.totalCents, detail.amountDueCents)
  val standing = DocsLogic.standing(doc.kind, doc.status, doc.dueDate, doc.paidAt, doc.paidVia, doc.acceptedAt, late, today, w)
  Card(modifier = modifier.semantics(mergeDescendants = true) {}, tone = CardTone.Forest, padding = 0.dp) {
    Row(
      modifier = Modifier.fillMaxWidth().padding(Space.card),
      verticalAlignment = Alignment.CenterVertically,
      horizontalArrangement = Arrangement.spacedBy(Space.sm),
    ) {
      Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(Space.xxs)) {
        LoroText(
          if (doc.customer.company.isEmpty()) doc.customer.name else "${doc.customer.name} · ${doc.customer.company}",
          TypeStyle.BodyStrong, Palette.onForest, maxLines = 1,
        )
        LoroText(
          Money.format(headline, w.lang), TypeStyle.Figure,
          if (doc.status == DocStatus.VOID) Palette.onForestMuted else Palette.onForest,
          maxLines = 1, shrink = true,
        )
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.xxs)) {
          if (overdue) LoroGlyph(LoroIcon.Error, tint = Palette.sun, size = 14.dp)
          LoroText(standing, TypeStyle.Caption, if (overdue) Palette.sun else Palette.onForestMuted)
        }
      }
      if (happy) Mascot(LoroMood.Celebrating, size = 64.dp)
    }
    if (seen != null) {
      Rule(color = Palette.onForest.copy(alpha = 0.14f))
      Row(
        modifier = Modifier.fillMaxWidth().padding(horizontal = Space.card, vertical = Space.sm),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Space.xs),
      ) {
        LoroGlyph(if (opened) LoroIcon.Eye else LoroIcon.EyeOff, tint = if (opened) Palette.leaf else Palette.onForestMuted, size = 16.dp)
        LoroText(seen, TypeStyle.Caption, if (opened) Palette.onForest else Palette.onForestMuted, modifier = Modifier.weight(1f))
      }
    }
  }
}

// MARK: The document itself

/** The invoice or estimate as a clean sheet, worded in the document's own language like the PDF. */
@Composable
internal fun DocPaper(detail: DocDetail, modifier: Modifier = Modifier) {
  val doc = detail.doc
  val lang = doc.lang
  val w = Words(lang)
  val invoice = doc.kind == DocKind.INVOICE

  // The business as it signs the document: its name, then who and where on one quiet line.
  // Each piece stays whole (a phone number never breaks in two): lines break at the dots.
  val under = (listOf(doc.business.ownerName) + DocsLogic.businessLines(doc.business))
    .filter { it.isNotEmpty() }
    .joinToString(" · ") { if (it.contains("@") || it.length > 24) it else it.replace(" ", "\u00A0") }

  val extras = ArrayList<Pair<String, List<String>>>()
  val pay = DocsLogic.paymentLines(doc.paymentMethods, lang)
  if (pay.isNotEmpty()) extras.add(w("Cómo pagar", "How to pay") to pay)
  val terms = DocsLogic.lateFeeTerms(doc.lateFee, doc.kind, lang)
  if (terms.isNotEmpty()) extras.add(w("Recargo por pago tardío", "Late fee") to listOf(terms))
  val notes = doc.notes.trim()
  if (notes.isNotEmpty()) extras.add(w("Notas", "Notes") to listOf(notes))

  val late = if (invoice && doc.status != DocStatus.PAID && doc.status != DocStatus.VOID) detail.lateFeeCents else 0

  Card(modifier = modifier, padding = 0.dp) {
    // Who it is from
    Column(Modifier.fillMaxWidth().padding(Space.card), verticalArrangement = Arrangement.spacedBy(Space.xxs)) {
      LoroText((if (invoice) w("Factura", "Invoice") else w("Estimado", "Estimate")).uppercase(), TypeStyle.Caption, Palette.muted, weight = FontWeight.Bold)
      LoroText(if (doc.business.name.isEmpty()) w("Tu negocio", "Your business") else doc.business.name, TypeStyle.Heading)
      if (under.isNotEmpty()) LoroText(under, TypeStyle.Caption, Palette.muted)
    }
    Rule()
    // Who it is for, and its dates
    Column(Modifier.fillMaxWidth().padding(Space.card), verticalArrangement = Arrangement.spacedBy(Space.sm)) {
      Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        LoroText(w("Para", "Bill to"), TypeStyle.Caption, Palette.muted, weight = FontWeight.SemiBold)
        LoroText(doc.customer.name, TypeStyle.BodyStrong)
        if (doc.customer.company.isNotEmpty()) LoroText(doc.customer.company, TypeStyle.Support)
        if (doc.customer.email.isNotEmpty()) LoroText(doc.customer.email, TypeStyle.Caption, Palette.muted, maxLines = 1)
        if (doc.customer.phone.isNotEmpty()) LoroText(Phone.pretty(doc.customer.phone), TypeStyle.Caption, Palette.muted)
      }
      Column(verticalArrangement = Arrangement.spacedBy(Space.xxs)) {
        PairRow(w("Número", "Number"), doc.number)
        PairRow(w("Fecha", "Date"), Dates.long(doc.issueDate, lang))
        PairRow(if (invoice) w("Vence", "Due") else w("Válido hasta", "Valid until"), Dates.long(doc.dueDate, lang))
      }
    }
    Rule()
    // The lines
    Column(Modifier.fillMaxWidth().padding(horizontal = Space.card, vertical = Space.xs)) {
      doc.items.forEachIndexed { index, item ->
        if (index > 0) Rule(color = Palette.line.copy(alpha = 0.5f))
        val about = item.detail
        val hasDetail = about != null && about.isNotEmpty()
        // The description gets the whole width; the sum sits under it, beside how it was worked out.
        Column(Modifier.fillMaxWidth().padding(vertical = Space.sm), verticalArrangement = Arrangement.spacedBy(2.dp)) {
          LoroText(item.description, if (hasDetail) TypeStyle.BodyStrong else TypeStyle.Body)
          if (about != null && about.isNotEmpty()) LoroText(about, TypeStyle.Support, Palette.muted)
          Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.sm)) {
            LoroText(
              DocsLogic.quantityLine(item.quantity, item.unitPriceCents, lang), TypeStyle.Caption, Palette.muted,
              modifier = Modifier.weight(1f), maxLines = 1, shrink = true,
            )
            LoroText(Money.format(item.totalCents, lang), TypeStyle.BodyStrong, maxLines = 1)
          }
        }
      }
    }
    Rule()
    // The sums
    Column(Modifier.fillMaxWidth().padding(Space.card), verticalArrangement = Arrangement.spacedBy(Space.xs)) {
      AmountRow(w("Subtotal", "Subtotal"), doc.subtotalCents, lang)
      if (doc.taxCents > 0) AmountRow(DocsLogic.taxLabel(doc.taxRate, doc.state, lang), doc.taxCents, lang)
      if (late > 0) {
        AmountRow(w("Total", "Total"), doc.totalCents, lang)
        AmountRow(w("Recargo por pago tardío (hoy)", "Late fee (today)"), late, lang, Palette.bad)
        BigRow(w("Total a pagar", "Amount due"), detail.amountDueCents, lang)
      } else {
        BigRow(w("Total", "Total"), doc.totalCents, lang)
      }
    }
    if (extras.isNotEmpty()) {
      Rule()
      Column(Modifier.fillMaxWidth().padding(Space.card), verticalArrangement = Arrangement.spacedBy(Space.md)) {
        for (extra in extras) {
          Column(verticalArrangement = Arrangement.spacedBy(Space.xxs)) {
            LoroText(extra.first, TypeStyle.Caption, Palette.muted, weight = FontWeight.SemiBold)
            for (line in extra.second) LoroText(line, TypeStyle.Support)
          }
        }
      }
    }
  }
}

@Composable
private fun PairRow(label: String, value: String) {
  Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.sm)) {
    LoroText(label, TypeStyle.Support, Palette.muted, modifier = Modifier.weight(1f), maxLines = 1)
    LoroText(value, TypeStyle.Support, maxLines = 1)
  }
}

@Composable
private fun AmountRow(label: String, cents: Int, lang: Lang, color: Color = Palette.ink) {
  Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.sm)) {
    LoroText(label, TypeStyle.Support, Palette.muted, modifier = Modifier.weight(1f))
    LoroText(Money.format(cents, lang), TypeStyle.Support, color, maxLines = 1)
  }
}

/**
 * The number that matters, big. On a narrow phone with a long amount it goes under its label
 * rather than shrinking.
 */
@Composable
private fun BigRow(label: String, cents: Int, lang: Lang) {
  SplitRow(Modifier.fillMaxWidth().padding(top = Space.xxs).semantics(mergeDescendants = true) {}) {
    LoroText(label, TypeStyle.BodyStrong, maxLines = 1)
    LoroText(Money.format(cents, lang), TypeStyle.Figure, maxLines = 1)
  }
}

// MARK: The ways to send

/** The sheet behind "Enviar": each way to send, where it goes, or why it can't go that way. */
@Composable
internal fun SendSheet(model: DocumentModel, onSend: (DocsLogic.SendWay) -> Unit, onOwnWhatsApp: () -> Unit) {
  val w = Words(model.lang)
  val estimate = model.doc?.kind == DocKind.ESTIMATE
  val name = DocsLogic.firstName(model.doc?.customer?.name ?: "")
  val to = if (name.isEmpty()) "" else " a $name"
  val toEn = if (name.isEmpty()) "" else " to $name"
  val notice = model.notice
  Column(
    modifier = Modifier
      .fillMaxWidth()
      .verticalScroll(rememberScrollState())
      .padding(horizontal = Space.screen)
      .padding(top = Space.xs, bottom = Space.xl),
    verticalArrangement = Arrangement.spacedBy(Space.md),
  ) {
    Column(verticalArrangement = Arrangement.spacedBy(Space.xxs)) {
      LoroText(w("¿Cómo se ${if (estimate) "lo" else "la"} mando$to?", "How should I send it$toEn?"), TypeStyle.Heading)
      LoroText(
        w("Le llega con el enlace para ver${if (estimate) "lo" else "la y pagarla"}.", "It arrives with the link to see it${if (estimate) "" else " and pay"}."),
        TypeStyle.Support, Palette.muted,
      )
    }
    RowGroup(model.sendOptions) { option ->
      val plain = option.way == DocsLogic.SendWay.EMAIL || option.way == DocsLogic.SendWay.SMS
      NavRow(
        icon = sendIcon(option.way),
        title = option.title,
        onClick = { if (option.way == DocsLogic.SendWay.WHATSAPP_MINE) onOwnWhatsApp() else onSend(option.way) },
        tint = if (!option.enabled) TileTint.Neutral else if (plain) TileTint.Sun else TileTint.Green,
        detail = option.blocked ?: option.detail,
        titleColor = if (option.enabled) Palette.ink else Palette.muted,
        busy = model.sending == option.way,
        chevron = option.enabled,
        enabled = option.enabled && !model.working,
      )
    }
    if (notice != null && notice.kind != DocumentModel.Notice.Kind.OK) {
      NoticeLine(noticeKind(notice.kind), notice.text)
    }
  }
}

private fun sendIcon(way: DocsLogic.SendWay): ImageVector = when (way) {
  DocsLogic.SendWay.EMAIL -> LoroIcon.Email
  DocsLogic.SendWay.SMS -> LoroIcon.Sms
  DocsLogic.SendWay.WHATSAPP_LORO -> LoroIcon.Forum
  DocsLogic.SendWay.WHATSAPP_MINE -> LoroIcon.Chat
}
