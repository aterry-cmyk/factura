package com.loroai.app.docs

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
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
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import com.loroai.app.data.*
import com.loroai.app.kit.*
import kotlinx.coroutines.launch
import java.time.Instant

// "Soporte" (the iPhone app's SupportView.swift): he tells the Loro team what happened, and reads
// their answers in the same place. The question and the box come first and never wait on the
// list; under them, the messages he has sent, newest first; the button stays at the bottom.

@Composable
fun SupportView(model: SupportModel, onBack: () -> Unit) {
  val lang = model.lang
  val w = Words(lang)
  val scope = rememberCoroutineScope()
  val haptics = rememberHaptics()
  val focusManager = LocalFocusManager.current
  var shown by remember { mutableStateOf(false) }
  // The long messages he has opened to read whole.
  var opened by remember { mutableStateOf<Set<String>>(emptySet()) }

  LaunchedEffect(Unit) {
    shown = true
    model.load()
  }
  BackHandler { onBack() }

  Screen {
    val compact = LocalCompact.current
    Column(Modifier.fillMaxSize()) {
      BackBar(w("Soporte", "Support"), onBack = onBack, backLabel = w("Atrás", "Back")) {
        // Android has no pull-to-refresh here: a button asks the server again.
        if (model.refreshing) {
          Box(Modifier.heightIn(min = 44.dp).padding(horizontal = Space.sm), contentAlignment = Alignment.Center) { LoroSpinner(size = 18.dp) }
        } else {
          LoroIconButton(
            LoroIcon.Refresh, label = w("Actualizar", "Refresh"),
            onClick = { scope.launch { model.refresh() } },
            look = IconLook.Plain, enabled = model.phase !is LoadPhase.Loading,
          )
        }
      }
      Column(
        modifier = Modifier
          .weight(1f)
          .fillMaxWidth()
          .verticalScroll(rememberScrollState())
          .padding(horizontal = Space.screen)
          .padding(top = Space.xs, bottom = Space.xl),
        verticalArrangement = Arrangement.spacedBy(Space.lg),
      ) {
        WriteSection(model, compact, Modifier.arrives(0, shown))
        History(
          model = model, opened = opened,
          onToggle = { id -> opened = if (opened.contains(id)) opened - id else opened + id },
          onRetry = { scope.launch { model.retry() } },
          modifier = Modifier.arrives(1, shown),
        )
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
        val notice = model.notice
        AnimatedVisibility(visible = notice != null, enter = Motion.riseIn(), exit = Motion.riseOut()) {
          if (notice != null) NoticeLine(if (notice.ok) NoticeKind.Ok else NoticeKind.Bad, notice.text)
        }
        LoroButton(
          if (model.sending) w("Enviando…", "Sending…") else w("Enviar", "Send"),
          onClick = {
            // The keyboard steps aside so the answer to "did it go?" is in view.
            focusManager.clearFocus()
            scope.launch { if (model.send()) haptics.success() else if (model.boxError != null) haptics.warning() else haptics.error() }
          },
          busy = model.sending,
          enabled = model.canSend || model.sending,
        )
      }
    }
  }
}

// MARK: Writing

/** Loro and the question, what it is about, and the box. */
@Composable
private fun WriteSection(model: SupportModel, compact: Boolean, modifier: Modifier = Modifier) {
  val w = Words(model.lang)
  Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(if (compact) Space.sm else Space.md)) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.sm)) {
      MascotBadge(model.mood, diameter = if (compact) 52.dp else 64.dp)
      Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
        LoroText(w("Cuéntanos qué pasó", "Tell us what happened"), TypeStyle.Title, modifier = Modifier.semantics { heading() }, maxLines = 2, shrink = true)
        LoroText(w("Le llega al equipo de Loro.", "It goes to the Loro team."), TypeStyle.Support, Palette.muted)
      }
    }
    Column(verticalArrangement = Arrangement.spacedBy(Space.xxs)) {
      // Chips carry their own air above and below, so the rows need none between them.
      val aboutLabel = w("De qué se trata", "What it's about")
      Flow(modifier = Modifier.fillMaxWidth().semantics { contentDescription = aboutLabel }, spacing = Space.xs, lineSpacing = 0.dp) {
        for (topic in SupportLogic.Topic.entries) {
          Chip(SupportLogic.topicName(topic, w), onClick = { model.topic = topic }, on = model.topic == topic, enabled = !model.sending)
        }
      }
      MessageBox(model, compact)
      UnderBox(model)
    }
  }
}

/** Where he writes: room for a few lines from the start, so it reads as a place to explain. */
@Composable
private fun MessageBox(model: SupportModel, compact: Boolean) {
  val w = Words(model.lang)
  val source = remember { MutableInteractionSource() }
  val focused by source.collectIsFocusedAsState()
  val bad = model.boxError != null
  val ring by animateColorAsState(if (bad) Palette.bad else if (focused) Palette.green else Palette.line, Motion.quick(), label = "support")
  val shape = RoundedCornerShape(Radius.md)
  val ink = Palette.ink
  val boxLabel = w("Tu mensaje", "Your message")
  // The field itself is as tall as the box, so a touch anywhere in it puts the cursor there.
  Box(
    modifier = Modifier
      .fillMaxWidth()
      .background(Palette.surface, shape)
      .border(if (focused || bad) 2.dp else 1.dp, ring, shape)
      .padding(horizontal = Space.md, vertical = Space.sm),
  ) {
    BasicTextField(
      value = model.text,
      onValueChange = { model.type(it) },
      modifier = Modifier.fillMaxWidth().heightIn(min = if (compact) 66.dp else 96.dp).semantics { contentDescription = boxLabel },
      enabled = !model.sending,
      textStyle = TypeStyle.Body.textStyle.copy(color = ink),
      keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
      maxLines = 12,
      interactionSource = source,
      cursorBrush = SolidColor(Palette.green),
      decorationBox = { inner ->
        Box(Modifier.fillMaxWidth()) {
          // The example, drawn here so it is always quiet grey; it changes with the kind of message.
          if (model.text.isEmpty()) LoroText(SupportLogic.placeholder(model.topic, w), TypeStyle.Body, Palette.muted.copy(alpha = 0.55f))
          inner()
        }
      },
    )
  }
}

/** Under the box: what's wrong with the message, and how much room is left once it runs low. */
@Composable
private fun UnderBox(model: SupportModel) {
  val error = model.boxError
  val counter = model.counter
  AnimatedVisibility(visible = error != null || counter != null, enter = Motion.riseIn(), exit = Motion.riseOut()) {
    Row(
      modifier = Modifier.fillMaxWidth().padding(top = Space.xxs).padding(horizontal = Space.xxs),
      horizontalArrangement = Arrangement.spacedBy(Space.xs),
    ) {
      Row(Modifier.weight(1f), horizontalArrangement = Arrangement.spacedBy(Space.xxs)) {
        if (error != null) {
          LoroGlyph(LoroIcon.Error, tint = Palette.bad, size = 14.dp, modifier = Modifier.padding(top = 2.dp))
          LoroText(error, TypeStyle.Caption, Palette.bad, modifier = Modifier.weight(1f))
        }
      }
      if (counter != null) {
        LoroText(counter, TypeStyle.Caption, if (model.overLimit) Palette.bad else Palette.muted, maxLines = 1, weight = if (model.overLimit) FontWeight.Bold else FontWeight.Medium)
      }
    }
  }
}

// MARK: What he sent before

@Composable
private fun History(model: SupportModel, opened: Set<String>, onToggle: (String) -> Unit, onRetry: () -> Unit, modifier: Modifier = Modifier) {
  val lang = model.lang
  val w = Words(lang)
  Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Space.xs)) {
    SectionLabel(w("Tus mensajes", "Your messages"))
    when (val phase = model.phase) {
      is LoadPhase.Loading -> LoadingNote(w("Buscando tus mensajes…", "Getting your messages…"))
      is LoadPhase.Failed -> {
        // Writing still works without the list, so its failure stays small.
        NoticeLine(NoticeKind.Bad, phase.sentence)
        LoroButton(w("Intentar otra vez", "Try again"), onClick = onRetry, kind = ButtonKind.Quiet, size = ButtonSize.Regular, fill = false)
      }
      is LoadPhase.Ready ->
        if (model.tickets.isEmpty()) {
          Card(tone = CardTone.Soft) {
            LoroText(
              w("Todavía no nos has escrito. Lo que mandes y lo que te respondamos queda aquí.", "You haven't written to us yet. What you send and what we answer stays here."),
              TypeStyle.Support, Palette.muted,
            )
          }
        } else {
          val now = model.now()
          Column(verticalArrangement = Arrangement.spacedBy(Space.sm)) {
            for (ticket in model.tickets) {
              TicketCard(ticket, lang, now, open = opened.contains(ticket.id), onToggle = { onToggle(ticket.id) })
            }
          }
        }
    }
  }
}

/** One message he sent: where it stands, when, his words, and the team's answer under them. */
@Composable
private fun TicketCard(ticket: SupportTicket, lang: Lang, now: Instant, open: Boolean, onToggle: () -> Unit) {
  val w = Words(lang)
  val long = ticket.message.length > SupportLogic.LONG_FROM
  val tone = when (SupportLogic.statusTone(ticket.status)) {
    SupportLogic.Tone.WAIT -> PillTone.Wait
    SupportLogic.Tone.GOOD -> PillTone.Good
    SupportLogic.Tone.NEUTRAL -> PillTone.Neutral
  }
  Card {
    Column(verticalArrangement = Arrangement.spacedBy(Space.sm)) {
      Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.xs)) {
        StatusPill(SupportLogic.statusName(ticket.status, w), tone)
        Box(Modifier.weight(1f))
        LoroText(SupportLogic.whenText(ticket.createdAt, lang, now), TypeStyle.Caption, Palette.muted, maxLines = 1)
      }
      Column(verticalArrangement = Arrangement.spacedBy(Space.xxs)) {
        LoroText(SupportLogic.label(ticket, w), TypeStyle.Caption, Palette.muted, maxLines = 1)
        LoroText(ticket.message, TypeStyle.Body, modifier = Modifier.fillMaxWidth(), maxLines = if (long && !open) 4 else Int.MAX_VALUE)
        if (long) {
          Pressable(onClick = onToggle, modifier = Modifier.heightIn(min = Sizes.tap), alignment = Alignment.CenterStart) {
            LoroText(if (open) w("Ver menos", "Show less") else w("Ver todo", "Show all"), TypeStyle.Caption, Palette.green, maxLines = 1, weight = FontWeight.Bold)
          }
        }
      }
      if (ticket.reply.isNotEmpty()) {
        // The team's answer, set apart in green so it is the first thing found on coming back.
        Column(
          modifier = Modifier
            .fillMaxWidth()
            .background(Palette.greenSoft, RoundedCornerShape(Radius.md))
            .padding(horizontal = Space.sm, vertical = Space.xs),
          verticalArrangement = Arrangement.spacedBy(Space.xxs),
        ) {
          Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.xs)) {
            LoroText(w("El equipo de Loro", "The Loro team"), TypeStyle.Caption, Palette.green, modifier = Modifier.weight(1f), maxLines = 1, weight = FontWeight.Bold)
            val answered = SupportLogic.whenText(ticket.answeredAt ?: "", lang, now)
            if (answered.isNotEmpty()) LoroText(answered, TypeStyle.Caption, Palette.muted, maxLines = 1)
          }
          LoroText(ticket.reply, TypeStyle.Body, modifier = Modifier.fillMaxWidth())
        }
      }
    }
  }
}
