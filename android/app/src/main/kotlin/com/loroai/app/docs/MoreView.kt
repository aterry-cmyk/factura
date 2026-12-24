package com.loroai.app.docs

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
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
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.loroai.app.data.*
import com.loroai.app.kit.*
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonPrimitive

// The "Más" tab: who you are and your plan, then everything that isn't one of the other tabs.
// Most rows open one of Loro's web pages inside the app; the paths are the web app's own.

/**
 * @param onClients show the clients list.
 * @param onOpenWeb open one of Loro's web pages (the web path, e.g. "/settings#pagos"), or one of
 *   the app's own screens: `MorePaths.pricesPath` (his price list), `MorePaths.supportPath` (support).
 * @param onSignOut he confirmed "Cerrar sesión".
 */
@Composable
fun MoreView(app: AppModel, onClients: () -> Unit, onOpenWeb: (String) -> Unit, onSignOut: () -> Unit) {
  val w = app.words
  val scope = rememberCoroutineScope()
  val haptics = rememberHaptics()
  val me = app.me
  var confirmSignOut by remember { mutableStateOf(false) }
  var savingLang by remember { mutableStateOf<Lang?>(null) }
  var langError by remember { mutableStateOf<String?>(null) }
  var shown by remember { mutableStateOf(false) }

  LaunchedEffect(Unit) { shown = true }

  val setLang: (Lang) -> Unit = { next ->
    val current = app.me
    if (current != null && next != current.lang && savingLang == null) {
      savingLang = next
      langError = null
      scope.launch {
        try {
          app.service.saveSettings(mapOf("lang" to JsonPrimitive(next.raw)))
          app.update { it.copy(settings = it.settings.copy(lang = next)) }
          haptics.success()
        } catch (e: ApiError) {
          langError = app.handle(e)
          haptics.error()
        } finally {
          savingLang = null
        }
      }
    }
  }

  Screen {
    Column(Modifier.fillMaxSize()) {
      TopBar(w("Más", "More"))
      Column(
        modifier = Modifier
          .weight(1f)
          .fillMaxWidth()
          .verticalScroll(rememberScrollState())
          .padding(horizontal = Space.screen)
          .padding(top = Space.xs, bottom = Space.xl),
        verticalArrangement = Arrangement.spacedBy(Space.md),
      ) {
        if (me == null) {
          LoadingNote(w("Un momento…", "One moment…"))
        } else {
          MeCard(me, w, Modifier.arrives(0, shown))
          MoreRows.groups(me, w).forEachIndexed { index, group ->
            Column(Modifier.fillMaxWidth().arrives(index + 1, shown), verticalArrangement = Arrangement.spacedBy(Space.xs)) {
              if (group.title.isNotEmpty()) SectionLabel(group.title)
              RowGroup(group.rows) { row ->
                if (row.key == MoreRows.Key.LANGUAGE) {
                  LanguageRow(current = savingLang ?: me.lang, saving = savingLang != null, w = w, onPick = setLang)
                } else {
                  NavRow(
                    icon = moreIcon(row.key),
                    title = row.title,
                    onClick = {
                      val path = row.path
                      if (row.key == MoreRows.Key.CLIENTS) onClients() else if (path != null) onOpenWeb(path)
                    },
                    tint = tileTint(row.tint),
                    detail = row.detail,
                    detailColor = if (row.on) Palette.green else Palette.muted,
                    end = {
                      val count = row.count
                      if (count != null) LoroText("$count", TypeStyle.Support, Palette.muted, maxLines = 1)
                    },
                  )
                }
              }
              val problem = langError
              AnimatedVisibility(
                visible = problem != null && group.rows.any { it.key == MoreRows.Key.LANGUAGE },
                enter = Motion.riseIn(), exit = Motion.riseOut(),
              ) {
                if (problem != null) NoticeLine(NoticeKind.Bad, problem)
              }
            }
          }
          LoroButton(
            w("Cerrar sesión", "Sign out"),
            onClick = { confirmSignOut = true },
            modifier = Modifier.padding(top = Space.xs),
            kind = ButtonKind.Danger, size = ButtonSize.Regular,
          )
        }
      }
    }
  }

  if (confirmSignOut) {
    ConfirmDialog(
      title = w("¿Cerrar sesión?", "Sign out?"),
      message = w("Sales de Loro en este teléfono. Tus facturas quedan guardadas.", "You leave Loro on this phone. Your invoices stay saved."),
      confirm = w("Cerrar sesión", "Sign out"),
      cancel = w("Cancelar", "Cancel"),
      onConfirm = {
        confirmSignOut = false
        onSignOut()
      },
      onDismiss = { confirmSignOut = false },
    )
  }
}

private fun tileTint(tint: MoreRows.Tint): TileTint = when (tint) {
  MoreRows.Tint.SUN -> TileTint.Sun
  MoreRows.Tint.GREEN -> TileTint.Green
  MoreRows.Tint.NEUTRAL -> TileTint.Neutral
  MoreRows.Tint.BAD -> TileTint.Bad
}

private fun moreIcon(key: MoreRows.Key): ImageVector = when (key) {
  MoreRows.Key.CLIENTS -> LoroIcon.People
  MoreRows.Key.ESTIMATOR -> LoroIcon.Calculator
  MoreRows.Key.PRICES -> LoroIcon.PriceTag
  MoreRows.Key.MATERIALS -> LoroIcon.Store
  MoreRows.Key.TEAM -> LoroIcon.People
  MoreRows.Key.PAYMENTS -> LoroIcon.Card
  MoreRows.Key.WHATSAPP -> LoroIcon.Chat
  MoreRows.Key.SETTINGS -> LoroIcon.Settings
  MoreRows.Key.VOICE -> LoroIcon.Voice
  MoreRows.Key.ACCOUNT -> LoroIcon.Person
  MoreRows.Key.LANGUAGE -> LoroIcon.Language
  MoreRows.Key.ADMIN -> LoroIcon.Lock
  MoreRows.Key.SUPPORT -> LoroIcon.Support
  MoreRows.Key.HELP -> LoroIcon.Help
  MoreRows.Key.TERMS -> LoroIcon.Terms
  MoreRows.Key.PRIVACY -> LoroIcon.Lock
}

// MARK: Language

/** "Idioma" with Español / English beside it; the choice goes under the word on a narrow phone. */
@Composable
private fun LanguageRow(current: Lang, saving: Boolean, w: Words, onPick: (Lang) -> Unit) {
  Row(
    modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = Space.md, vertical = Space.xxs),
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.spacedBy(Space.sm),
  ) {
    IconTile(LoroIcon.Language, TileTint.Neutral)
    SplitRow(Modifier.weight(1f), gap = Space.xs) {
      Box(Modifier.heightIn(min = Sizes.tap), contentAlignment = Alignment.CenterStart) {
        LoroText(w("Idioma", "Language"), TypeStyle.BodyStrong, maxLines = 1)
      }
      Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.xs)) {
        if (saving) LoroSpinner(size = 18.dp)
        SegmentSwitch(
          options = listOf(Lang.ES to "Español", Lang.EN to "English"),
          selection = current,
          onSelect = onPick,
          fitted = true,
          enabled = !saving,
        )
      }
    }
  }
}

// MARK: Who and which plan

@Composable
internal fun MeCard(me: Me, w: Words, modifier: Modifier = Modifier) {
  val business = if (me.settings.name.isNotEmpty()) {
    me.settings.name
  } else if (me.account.name.isNotEmpty()) {
    me.account.name
  } else {
    w("Tu negocio", "Your business")
  }
  val person = if (me.user.name.isEmpty()) me.user.email else me.user.name
  val trial = DocsLogic.trialLine(me.account.trialDaysLeft, w)
  val usage = DocsLogic.usageLine(me.usage.documents, me.usage.documentsLimit, w)
  Card(modifier = modifier, tone = CardTone.Forest) {
    Column(verticalArrangement = Arrangement.spacedBy(Space.md)) {
      Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.sm)) {
        InitialsBadge(business, diameter = 52.dp, sun = true)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
          LoroText(business, TypeStyle.Heading, Palette.onForest, maxLines = 2)
          LoroText("$person · ${DocsLogic.roleName(me.isOwner, w)}", TypeStyle.Support, Palette.onForestMuted, maxLines = 1)
        }
      }
      if (trial != null || usage != null || me.account.planName.isNotEmpty()) {
        Box(Modifier.fillMaxWidth().height(1.dp).background(Palette.onForest.copy(alpha = 0.14f)))
        Column(verticalArrangement = Arrangement.spacedBy(Space.xs)) {
          // The plan, and how long the trial has left; the sentence drops to its own line when narrow.
          Flow(modifier = Modifier.fillMaxWidth(), spacing = Space.xs) {
            if (me.account.planName.isNotEmpty()) {
              Box(Modifier.background(Palette.sun, RoundedCornerShape(Radius.pill)).padding(horizontal = 10.dp, vertical = Space.xxs)) {
                LoroText(me.account.planName, TypeStyle.Caption, Palette.forest, maxLines = 1, weight = FontWeight.Bold)
              }
            }
            if (trial != null) {
              LoroText(trial, TypeStyle.Caption, Palette.onForest, modifier = Modifier.padding(vertical = Space.xxs), maxLines = 1)
            }
          }
          if (usage != null) {
            Column(Modifier.semantics(mergeDescendants = true) {}, verticalArrangement = Arrangement.spacedBy(6.dp)) {
              LoroText(usage, TypeStyle.Caption, Palette.onForestMuted)
              UsageBar(DocsLogic.usageFraction(me.usage.documents, me.usage.documentsLimit))
            }
          }
        }
      }
    }
  }
}

/** How much of the month's allowance is used. */
@Composable
internal fun UsageBar(fraction: Double, modifier: Modifier = Modifier) {
  val shape = RoundedCornerShape(Radius.pill)
  Box(modifier.fillMaxWidth().height(6.dp).background(Palette.onForest.copy(alpha = 0.16f), shape).clearAndSetSemantics {}) {
    // Never thinner than a dot, so a little use still shows.
    Box(Modifier.fillMaxWidth(fraction.toFloat().coerceIn(0.03f, 1f)).height(6.dp).background(Palette.sun, shape))
  }
}
