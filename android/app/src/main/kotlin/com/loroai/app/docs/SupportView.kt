package com.loroai.app.docs

import androidx.activity.compose.BackHandler
import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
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
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.loroai.app.data.*
import com.loroai.app.kit.*
import kotlinx.coroutines.launch

// "Soporte": he tells the Loro team what happened, and reads their answers in the same place.
// The form is always there. Under it, the messages he has sent, newest first, each with its
// status and the team's answer when there is one.

@Composable
fun SupportView(model: SupportModel, onBack: () -> Unit) {
  val lang = model.lang
  val w = Words(lang)
  val scope = rememberCoroutineScope()
  val haptics = rememberHaptics()
  val focusManager = LocalFocusManager.current
  var shown by remember { mutableStateOf(false) }
  var refreshing by remember { mutableStateOf(false) }
  val phase = model.phase

  LaunchedEffect(Unit) {
    shown = true
    model.load()
  }
  BackHandler { onBack() }

  fun send() {
    focusManager.clearFocus()
    scope.launch {
      if (model.send()) {
        haptics.success()
        // The server's list is the truth: it has the ticket's number and anything answered meanwhile.
        model.load()
      } else {
        haptics.error()
      }
    }
  }

  Screen {
    Column(Modifier.fillMaxSize()) {
      BackBar(w("Soporte", "Support"), onBack = onBack, backLabel = w("Atrás", "Back")) {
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
      Column(
        modifier = Modifier
          .weight(1f)
          .fillMaxWidth()
          .verticalScroll(rememberScrollState())
          .padding(horizontal = Space.screen)
          .padding(top = Space.xxs, bottom = Space.xl),
        verticalArrangement = Arrangement.spacedBy(Space.lg),
      ) {
        TellUsBox(model, onSend = { send() }, modifier = Modifier.arrives(0, shown))

        Column(Modifier.fillMaxWidth().arrives(1, shown), verticalArrangement = Arrangement.spacedBy(Space.xs)) {
          SectionLabel(w("Tus mensajes", "Your messages"))
          when (phase) {
            is LoadPhase.Loading -> LoadingNote(w("Buscando tus mensajes…", "Getting your messages…"))
            is LoadPhase.Failed -> {
              NoticeLine(NoticeKind.Warn, phase.sentence)
              // A server without support has nothing to ask again; anything else is worth another try.
              if (!model.unavailable) {
                LoroButton(
                  w("Intentar otra vez", "Try again"),
                  onClick = { scope.launch { model.retry() } },
                  kind = ButtonKind.Quiet, size = ButtonSize.Regular, fill = false,
                )
              }
            }
            is LoadPhase.Ready ->
              if (model.tickets.isEmpty()) {
                LoroText(
                  w("Todavía no has mandado ninguno. Cuando escribas, la respuesta llega aquí.", "You haven't sent any yet. When you write, the answer arrives here."),
                  TypeStyle.Support, Palette.muted, modifier = Modifier.padding(horizontal = Space.xxs),
                )
              } else {
                Column(verticalArrangement = Arrangement.spacedBy(Space.sm)) {
                  for (ticket in model.tickets) TicketCard(ticket, lang)
                }
              }
          }
        }
      }
    }
  }
}

/** "Cuéntanos qué pasó": what it is about, the words, and Enviar. */
@Composable
private fun TellUsBox(model: SupportModel, onSend: () -> Unit, modifier: Modifier = Modifier) {
  val w = Words(model.lang)
  val compact = LocalCompact.current
  val focus = remember { FocusRequester() }
  val source = remember { MutableInteractionSource() }
  val focused by source.collectIsFocusedAsState()
  val bad = model.tooLong
  val ring by animateColorAsState(if (bad) Palette.bad else if (focused) Palette.green else Palette.line, Motion.quick(), label = "support")
  val shape = RoundedCornerShape(Radius.md)
  val ink = Palette.ink
  val boxLabel = w("Tu mensaje", "Your message")
  val notice = model.notice
  Card(modifier = modifier, tone = CardTone.Soft) {
    Column(verticalArrangement = Arrangement.spacedBy(Space.sm)) {
      Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.sm)) {
        MascotBadge(
          if (model.sending) LoroMood.Thinking else if (notice?.ok == true) LoroMood.Celebrating else if (notice != null) LoroMood.Sorry else LoroMood.Attentive,
          diameter = if (compact) 44.dp else 52.dp,
        )
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
          LoroText(
            w("Cuéntanos qué pasó", "Tell us what happened"), TypeStyle.Heading,
            modifier = Modifier.semantics { heading() }, maxLines = 1, shrink = true,
          )
          // A short screen keeps the room for the box.
          if (!compact) {
            LoroText(w("Lo lee el equipo de Loro y te responde aquí.", "The Loro team reads it and answers you here."), TypeStyle.Caption, Palette.muted)
          }
        }
      }
      // What it is about. The chips already carry their own air.
      Flow(modifier = Modifier.fillMaxWidth(), spacing = Space.xs, lineSpacing = 0.dp) {
        for (topic in SupportLogic.Topic.entries) {
          Chip(topic.label(w), onClick = { model.topic = topic }, on = model.topic == topic, enabled = !model.sending)
        }
      }
      Box(
        modifier = Modifier
          .fillMaxWidth()
          .heightIn(min = if (compact) 96.dp else 132.dp)
          .background(Palette.surface, shape)
          .border(if (focused || bad) 2.dp else 1.dp, ring, shape)
          .padding(horizontal = Space.md, vertical = Space.sm),
      ) {
        BasicTextField(
          value = model.message,
          onValueChange = { model.type(it) },
          modifier = Modifier.fillMaxWidth().focusRequester(focus).semantics { contentDescription = boxLabel },
          enabled = !model.sending,
          textStyle = TypeStyle.Body.textStyle.copy(color = ink),
          keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
          maxLines = 10,
          interactionSource = source,
          cursorBrush = SolidColor(Palette.green),
          decorationBox = { inner ->
            Box {
              // The example, drawn here so it is always quiet grey.
              if (model.message.isEmpty()) {
                LoroText(
                  w("Qué estabas haciendo y qué salió mal. O tu pregunta, o tu idea.", "What you were doing and what went wrong. Or your question, or your idea."),
                  TypeStyle.Body, Palette.muted.copy(alpha = 0.55f),
                )
              }
              inner()
            }
          },
        )
      }
      val counter = model.counter
      if (counter != null) {
        LoroText(counter, TypeStyle.Caption, if (bad) Palette.bad else Palette.muted, modifier = Modifier.fillMaxWidth(), maxLines = 1, align = TextAlign.End)
      }
      if (notice != null) NoticeLine(if (notice.ok) NoticeKind.Ok else NoticeKind.Bad, notice.text)
      // With nothing written yet, Enviar puts the cursor in the box instead of sitting there grey.
      LoroButton(
        if (model.sending) w("Enviando…", "Sending…") else w("Enviar", "Send"),
        onClick = {
          if (model.canSend) {
            onSend()
          } else if (!model.sending) {
            try {
              focus.requestFocus()
            } catch (_: IllegalStateException) {
              // The box isn't on screen yet: nothing to focus.
            }
          }
        },
        kind = ButtonKind.Strong, size = ButtonSize.Regular, busy = model.sending, icon = LoroIcon.Send,
      )
    }
  }
}

/** One message he sent: its number and topic, where it stands, his words, and the team's answer. */
@Composable
private fun TicketCard(ticket: SupportTicket, lang: Lang) {
  val w = Words(lang)
  val tone = if (SupportLogic.answered(ticket.status)) PillTone.Good else if (SupportLogic.closed(ticket.status)) PillTone.Neutral else PillTone.Wait
  val date = SupportLogic.date(ticket.createdAt, lang)
  Card(modifier = Modifier.semantics(mergeDescendants = true) {}) {
    Column(verticalArrangement = Arrangement.spacedBy(Space.xs)) {
      Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(Space.xs)) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
          LoroText(SupportLogic.title(ticket, w), TypeStyle.BodyStrong, maxLines = 1, shrink = true)
          if (date.isNotEmpty()) LoroText(date, TypeStyle.Caption, Palette.muted, maxLines = 1)
        }
        StatusPill(SupportLogic.statusLabel(ticket.status, w), tone)
      }
      LoroText(ticket.message, TypeStyle.Body)
      if (ticket.reply.isNotEmpty()) {
        Column(
          modifier = Modifier
            .fillMaxWidth()
            .background(Palette.greenSoft, RoundedCornerShape(Radius.md))
            .padding(horizontal = Space.sm, vertical = Space.xs),
          verticalArrangement = Arrangement.spacedBy(2.dp),
        ) {
          val answered = SupportLogic.date(ticket.answeredAt ?: "", lang)
          LoroText(
            w("El equipo de Loro", "The Loro team") + (if (answered.isEmpty()) "" else " · $answered"),
            TypeStyle.Caption, Palette.green, maxLines = 1, weight = FontWeight.Bold,
          )
          LoroText(ticket.reply, TypeStyle.Body)
        }
      }
    }
  }
}
