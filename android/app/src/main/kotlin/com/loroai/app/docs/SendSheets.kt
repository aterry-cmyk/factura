package com.loroai.app.docs

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.loroai.app.data.*
import com.loroai.app.kit.*
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

// What surrounds sending on a document's page: asking for the client's cell number or email,
// sending later, the note that says a send is scheduled, Loro's automatic follow-ups, and the
// question after changing a document that was already sent. The wording and the rules are in
// `SendLogic.kt`; this file draws.

// MARK: The client's phone and email

/** "¿A dónde se la mandamos?": the two fields, one is enough. */
@Composable
internal fun ContactSheet(model: DocumentModel, onSave: () -> Unit) {
  val w = Words(model.lang)
  val kind = model.doc?.kind ?: DocKind.INVOICE
  val name = DocsLogic.firstName(model.doc?.customer?.name ?: "")
  Column(
    modifier = Modifier
      .fillMaxWidth()
      .verticalScroll(rememberScrollState())
      .padding(horizontal = Space.screen)
      .padding(top = Space.xs, bottom = Space.xl),
    verticalArrangement = Arrangement.spacedBy(Space.md),
  ) {
    Column(verticalArrangement = Arrangement.spacedBy(Space.xxs)) {
      LoroText(ContactLogic.title(kind, w), TypeStyle.Heading, modifier = Modifier.semantics { heading() })
      LoroText(ContactLogic.hint(w), TypeStyle.Support, Palette.muted)
    }
    LoroField(
      label = if (name.isEmpty()) w("Celular del cliente", "Client's cell number") else w("Celular de $name", "$name's cell number"),
      value = model.contactPhone,
      onValueChange = { model.contactPhone = it },
      placeholder = "(301) 555-0100", kind = FieldKind.Phone, enabled = !model.savingContact,
    )
    LoroField(
      label = if (name.isEmpty()) w("Correo del cliente", "Client's email") else w("Correo de $name", "$name's email"),
      value = model.contactEmail,
      onValueChange = { model.contactEmail = it },
      placeholder = w("correo@ejemplo.com", "name@example.com"), kind = FieldKind.Email, enabled = !model.savingContact,
      onSubmit = onSave,
    )
    val error = model.contactError
    if (error != null) NoticeLine(NoticeKind.Bad, error)
    LoroButton(
      if (model.savingContact) w("Guardando…", "Saving…") else w("Guardar y seguir", "Save and continue"),
      onClick = onSave, busy = model.savingContact,
    )
  }
}

// MARK: Sending later

/** When and how: a day, a time in 15-minute steps, and the way it goes out. */
@Composable
internal fun ScheduleSheet(model: DocumentModel, onSchedule: () -> Unit, onAddContact: () -> Unit) {
  val lang = model.lang
  val w = Words(lang)
  val invoice = model.doc?.kind != DocKind.ESTIMATE
  val today = model.clock().toLocalDate()
  Column(
    modifier = Modifier
      .fillMaxWidth()
      .verticalScroll(rememberScrollState())
      .padding(top = Space.xs, bottom = Space.xl),
    verticalArrangement = Arrangement.spacedBy(Space.md),
  ) {
    Column(Modifier.padding(horizontal = Space.screen), verticalArrangement = Arrangement.spacedBy(Space.xxs)) {
      LoroText(w("¿Cuándo se ${if (invoice) "la" else "lo"} mando?", "When should I send it?"), TypeStyle.Heading, modifier = Modifier.semantics { heading() })
      LoroText(w("Loro ${if (invoice) "la" else "lo"} manda a esa hora, aunque no tengas la app abierta.", "Loro sends it at that time, even with the app closed."), TypeStyle.Support, Palette.muted)
    }

    // The day: today, tomorrow, and the ones after, in a row that scrolls sideways.
    Column(verticalArrangement = Arrangement.spacedBy(Space.xxs)) {
      SectionLabel(w("Día", "Day"), Modifier.padding(horizontal = Space.screen))
      Row(
        modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = Space.screen),
        horizontalArrangement = Arrangement.spacedBy(Space.xs),
      ) {
        for (day in LaterLogic.days(today)) {
          Chip(LaterLogic.dayLabel(day, today, lang), onClick = { model.scheduleDay = day }, on = model.scheduleDay == day, enabled = !model.scheduling)
        }
      }
    }

    // The time: earlier and later in 15-minute steps, and the three times people ask for most.
    Column(Modifier.padding(horizontal = Space.screen), verticalArrangement = Arrangement.spacedBy(Space.xs)) {
      SectionLabel(w("Hora", "Time"))
      Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.sm)) {
        LoroIconButton(
          LoroIcon.Remove, label = w("15 minutos antes", "15 minutes earlier"),
          onClick = { model.scheduleMinutes = LaterLogic.stepped(model.scheduleMinutes, -1) }, enabled = !model.scheduling,
        )
        LoroText(
          LaterLogic.timeLabel(model.scheduleMinutes, lang), TypeStyle.Figure,
          modifier = Modifier.weight(1f), maxLines = 1, align = TextAlign.Center, shrink = true,
        )
        LoroIconButton(
          LoroIcon.Add, label = w("15 minutos después", "15 minutes later"),
          onClick = { model.scheduleMinutes = LaterLogic.stepped(model.scheduleMinutes, 1) }, enabled = !model.scheduling,
        )
      }
      Flow(modifier = Modifier.fillMaxWidth(), spacing = Space.xs, lineSpacing = 0.dp, centered = true) {
        for (minutes in LaterLogic.quickTimes) {
          Chip(LaterLogic.timeLabel(minutes, lang), onClick = { model.scheduleMinutes = minutes }, on = model.scheduleMinutes == minutes, enabled = !model.scheduling)
        }
      }
    }

    // How it goes out: the same ways as sending now.
    Column(Modifier.padding(horizontal = Space.screen), verticalArrangement = Arrangement.spacedBy(Space.xs)) {
      SectionLabel(w("Cómo", "How"))
      for (option in model.laterOptions) {
        if (option.enabled) {
          ChoiceRow(option.title, on = model.scheduleWay == option.way, onClick = { model.scheduleWay = option.way }, detail = option.detail)
        } else {
          // A way that can't be used says why, quietly.
          LoroText("${option.title}: ${option.blocked ?: ""}", TypeStyle.Caption, Palette.muted, modifier = Modifier.padding(horizontal = Space.xxs))
        }
      }
      LoroButton(
        w("Cambiar su celular o correo", "Change their cell number or email"),
        onClick = onAddContact, kind = ButtonKind.Quiet, size = ButtonSize.Compact, fill = false, icon = LoroIcon.Edit,
      )
    }

    Column(Modifier.padding(horizontal = Space.screen), verticalArrangement = Arrangement.spacedBy(Space.xs)) {
      val error = model.scheduleError
      if (error != null) NoticeLine(NoticeKind.Bad, error)
      LoroButton(
        if (model.scheduling) w("Programando…", "Scheduling…") else w("Programar envío", "Schedule it"),
        onClick = onSchedule, busy = model.scheduling, enabled = model.canSchedule || model.scheduling,
      )
    }
  }
}

/** "Programada: mañana a las 8:00 a. m., por texto", with Cambiar and Cancelar. */
@Composable
internal fun ScheduledCard(line: String, w: Words, cancelling: Boolean, enabled: Boolean, onChange: () -> Unit, onCancel: () -> Unit) {
  Card(tone = CardTone.Sun) {
    Column(verticalArrangement = Arrangement.spacedBy(Space.sm)) {
      Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.xs)) {
        LoroGlyph(LoroIcon.Clock, tint = Palette.forest, size = 18.dp)
        LoroText(line, TypeStyle.BodyStrong, Palette.forest, modifier = Modifier.weight(1f))
      }
      // Side by side when there's room; one under the other on a narrow phone, never cut.
      Flow(spacing = Space.xs, lineSpacing = 0.dp) {
        LoroButton(w("Cambiar", "Change"), onClick = onChange, kind = ButtonKind.Strong, size = ButtonSize.Compact, fill = false, enabled = enabled && !cancelling)
        LoroButton(w("Cancelar envío", "Cancel it"), onClick = onCancel, kind = ButtonKind.Quiet, size = ButtonSize.Compact, fill = false, busy = cancelling, enabled = enabled || cancelling)
      }
    }
  }
}

// MARK: After editing one that was already sent

/** "Guardada. ¿Se la mandas otra vez?" */
@Composable
internal fun ResendQuestion(kind: DocKind, w: Words, onYes: () -> Unit, onNo: () -> Unit) {
  Card(tone = CardTone.Sun) {
    Column(verticalArrangement = Arrangement.spacedBy(Space.sm)) {
      LoroText(EditLogic.resendQuestion(kind, w), TypeStyle.BodyStrong, Palette.forest)
      Flow(spacing = Space.xs, lineSpacing = 0.dp) {
        LoroButton(w("Enviar de nuevo", "Send it again"), onClick = onYes, kind = ButtonKind.Strong, size = ButtonSize.Compact, fill = false)
        LoroButton(w("Ahora no", "Not now"), onClick = onNo, kind = ButtonKind.Quiet, size = ButtonSize.Compact, fill = false)
      }
    }
  }
}

// MARK: Loro's automatic follow-ups

/** "Seguimiento automático": the switch, and what Loro will do next. */
@Composable
internal fun FollowUpCard(followUps: FollowUps, doc: Doc, lang: Lang, today: LocalDate, busy: Boolean, enabled: Boolean, onSwitch: (Boolean) -> Unit) {
  val w = Words(lang)
  Card {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.sm)) {
      IconTile(LoroIcon.Bell, if (followUps.on) TileTint.Green else TileTint.Neutral)
      Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
        LoroText(FollowUpLogic.title(w), TypeStyle.BodyStrong, maxLines = 1, shrink = true)
        LoroText(FollowUpLogic.line(followUps, doc, lang, today), TypeStyle.Caption, Palette.muted)
      }
      if (busy) LoroSpinner(size = 18.dp)
      LoroSwitch(on = followUps.on, onChange = onSwitch, label = FollowUpLogic.title(w), enabled = enabled && !busy)
    }
  }
}

/** A switch in Loro's colours: green when on. A full tap tall. */
@Composable
internal fun LoroSwitch(on: Boolean, onChange: (Boolean) -> Unit, label: String, enabled: Boolean = true) {
  val haptics = rememberHaptics()
  val track by animateColorAsState(if (on) Palette.green else Palette.line, Motion.quick(), label = "switch")
  val thumb by animateDpAsState(if (on) 20.dp else 2.dp, label = "thumb")
  Box(
    modifier = Modifier
      .heightIn(min = Sizes.tap)
      .toggleable(
        value = on, enabled = enabled, role = Role.Switch,
        onValueChange = {
          haptics.select()
          onChange(it)
        },
      )
      .semantics { contentDescription = label },
    contentAlignment = Alignment.Center,
  ) {
    Box(Modifier.width(46.dp).heightIn(min = 28.dp).background(if (enabled) track else track.copy(alpha = 0.5f), RoundedCornerShape(Radius.pill)), contentAlignment = Alignment.CenterStart) {
      Box(Modifier.offset(x = thumb).size(24.dp).background(Color.White, CircleShape))
    }
  }
}

/** What "now" is for the lines that say when: the document page asks its model's clock. */
internal fun DocumentModel.nowInstant(): Instant = clock().toInstant()
internal fun DocumentModel.zone(): ZoneId = clock().zone
