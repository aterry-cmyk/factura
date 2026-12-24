package com.loroai.app.kit

import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

// The bars: the bottom tabs, the top of a screen, the top of a set of questions.

enum class Tab {
  Loro, Invoices, Projects, More;

  fun icon(on: Boolean): ImageVector = when (this) {
    Loro -> if (on) LoroIcon.Forum else LoroIcon.ForumOutline
    Invoices -> if (on) LoroIcon.Document else LoroIcon.DocumentOutline
    Projects -> if (on) LoroIcon.Hammer else LoroIcon.HammerOutline
    More -> if (on) LoroIcon.Grid else LoroIcon.GridOutline
  }

  fun title(es: Boolean): String = when (this) {
    Loro -> "Loro"
    Invoices -> if (es) "Facturas" else "Invoices"
    Projects -> if (es) "Proyectos" else "Projects"
    More -> if (es) "Más" else "More"
  }
}

/** The bottom tabs: an icon and a word each, the current one filled. */
@Composable
fun TabBar(tab: Tab, onTab: (Tab) -> Unit, es: Boolean = true, modifier: Modifier = Modifier) {
  val haptics = rememberHaptics()
  Column(modifier.fillMaxWidth().background(Palette.surface)) {
    Hairline()
    Row(Modifier.fillMaxWidth().padding(horizontal = Space.sm).padding(top = Space.xs, bottom = Space.xxs)) {
      for (t in Tab.entries) {
        val on = tab == t
        val fill by animateColorAsState(if (on) Palette.sunSoft else Palette.surface, Motion.quick(), label = "tab")
        Pressable(
          onClick = {
            if (!on) {
              haptics.select()
              onTab(t)
            }
          },
          amount = 0.94f,
          tapFeel = false,
          role = Role.Tab,
          modifier = Modifier.weight(1f).semantics { selected = on },
        ) {
          Column(
            modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp).background(fill, RoundedCornerShape(Radius.md)),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center,
          ) {
            LoroGlyph(t.icon(on), tint = if (on) Palette.ink else Palette.muted, size = 24.dp)
            Spacer(Modifier.height(3.dp))
            LoroText(t.title(es), TypeStyle.Caption, if (on) Palette.ink else Palette.muted, maxLines = 1, weight = if (on) FontWeight.Bold else FontWeight.Medium)
          }
        }
      }
    }
  }
}

/** The top of a main screen: its title on the left, up to two round buttons on the right. */
@Composable
fun TopBar(title: String, modifier: Modifier = Modifier, trailing: @Composable RowScope.() -> Unit = {}) {
  Row(
    modifier = modifier.fillMaxWidth().heightIn(min = 52.dp).padding(horizontal = Space.screen),
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.spacedBy(Space.xs),
  ) {
    LoroText(title, TypeStyle.Title, modifier = Modifier.weight(1f).semantics { heading() }, maxLines = 1, shrink = true)
    trailing()
  }
}

/** The top of a pushed screen: back on the left, the title, and room for a button on the right. */
@Composable
fun BackBar(title: String, onBack: () -> Unit, backLabel: String = "Atrás", modifier: Modifier = Modifier, trailing: @Composable RowScope.() -> Unit = {}) {
  Row(
    modifier = modifier.fillMaxWidth().heightIn(min = 52.dp).padding(start = Space.xs, end = Space.screen),
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.spacedBy(Space.xxs),
  ) {
    LoroIconButton(LoroIcon.Back, label = backLabel, onClick = onBack, look = IconLook.Plain)
    LoroText(title, TypeStyle.Heading, modifier = Modifier.weight(1f).semantics { heading() }, maxLines = 1, shrink = true)
    trailing()
  }
}

/** The top of a set of questions: back, how far along, and a quiet way out. */
@Composable
fun WizardBar(
  step: Int,
  of: Int,
  canGoBack: Boolean,
  onBack: () -> Unit,
  modifier: Modifier = Modifier,
  backLabel: String = "Atrás",
  trailingTitle: String? = null,
  onTrailing: () -> Unit = {},
) {
  Row(
    modifier = modifier.fillMaxWidth().padding(horizontal = Space.sm),
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.spacedBy(Space.sm),
  ) {
    LoroIconButton(LoroIcon.Back, label = backLabel, onClick = onBack, look = IconLook.Plain, enabled = canGoBack, modifier = Modifier.alpha(if (canGoBack) 1f else 0f))
    StepProgress(step = step, of = of, modifier = Modifier.weight(1f))
    if (trailingTitle != null) {
      LoroButton(trailingTitle, onClick = onTrailing, kind = ButtonKind.Quiet, size = ButtonSize.Compact, fill = false)
    } else {
      Box(Modifier.size(Sizes.tap))
    }
  }
}
