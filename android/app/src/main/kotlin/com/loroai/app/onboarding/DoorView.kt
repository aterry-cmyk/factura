package com.loroai.app.onboarding

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.loroai.app.data.Lang
import com.loroai.app.data.LoroService
import com.loroai.app.data.Words
import com.loroai.app.kit.Chip
import com.loroai.app.kit.Elevation
import com.loroai.app.kit.LocalCompact
import com.loroai.app.kit.LoroButton
import com.loroai.app.kit.LoroText
import com.loroai.app.kit.Palette
import com.loroai.app.kit.Pressable
import com.loroai.app.kit.Radius
import com.loroai.app.kit.Screen
import com.loroai.app.kit.Sizes
import com.loroai.app.kit.Space
import com.loroai.app.kit.TypeStyle
import com.loroai.app.kit.arrives
import com.loroai.app.kit.elevation

// The first screen, signed out: the moving collage of Loro and what he does, one line that says it
// all, and the ways in: a phone number, or email. The same buttons sign someone in or start their
// account, so nobody has to know which one they need. (Apple's button is on Apple's phones only.)

/**
 * `onLang` runs when Español / English is tapped: it changes this screen and everything after it.
 * `onPhone` and `onEmail` open those two doors. `errorCode` shows a sentence above the buttons.
 */
@Composable
fun DoorView(
  lang: Lang,
  onLang: (Lang) -> Unit,
  service: LoroService,
  onPhone: () -> Unit,
  onEmail: () -> Unit,
  modifier: Modifier = Modifier,
  errorCode: String? = null,
) {
  val w = Words(lang)
  // The headline and buttons rise in; in a still picture they are simply there.
  var arrived by remember { mutableStateOf(false) }
  val shown = arrived || LocalFrozenAt.current != null
  var legal by remember { mutableStateOf<LegalPage?>(null) }
  LaunchedEffect(Unit) { arrived = true }
  Screen(modifier) {
    // A short phone gets a smaller headline, not a cut-off button.
    val compact = LocalCompact.current
    val headline = if (compact) TypeStyle.Title else TypeStyle.Display
    // The second line, in Loro's yellow. On the light page the plain yellow is too pale to read,
    // so it takes the deeper yellow the buttons rest on.
    val sunLine = if (Palette.isDark) Palette.sun else Palette.sunDeep
    Column(Modifier.fillMaxSize()) {
      // The words and buttons take the room they need; the collage gets what is left.
      Collage(lang, Modifier.weight(1f).fillMaxWidth())
      Column(
        modifier = Modifier.fillMaxWidth().padding(horizontal = Space.screen),
        verticalArrangement = Arrangement.spacedBy(if (compact) Space.sm else Space.md),
        horizontalAlignment = Alignment.CenterHorizontally,
      ) {
        Column(
          modifier = Modifier.fillMaxWidth().arrives(0, shown).semantics(mergeDescendants = true) { heading() },
          horizontalAlignment = Alignment.CenterHorizontally,
        ) {
          LoroText(w("Tú hablas,", "You talk,"), headline, align = TextAlign.Center, shrink = true)
          LoroText(w("Loro factura.", "Loro invoices."), headline, sunLine, align = TextAlign.Center, shrink = true)
        }
        Column(Modifier.fillMaxWidth().arrives(1, shown), verticalArrangement = Arrangement.spacedBy(Space.sm)) {
          if (errorCode != null) ErrorNote(DoorWords.message(errorCode, w))
          LoroButton(w("Continuar con teléfono", "Continue with phone"), onClick = onPhone)
          // The quiet way in and the legal line: each a full tap tall, so they need no gap between.
          Column(Modifier.fillMaxWidth()) {
            Pressable(onClick = onEmail, modifier = Modifier.fillMaxWidth().heightIn(min = Sizes.tap)) {
              LoroText(w("Continuar con correo", "Continue with email"), TypeStyle.BodyStrong, maxLines = 1)
            }
            LegalLine(w, onOpen = { legal = it })
          }
        }
      }
    }
    // Español / English, small, in the corner. The two choices float on their own piece of page,
    // so they read over whatever tile is passing.
    val pill = RoundedCornerShape(Radius.pill)
    Row(
      modifier = Modifier
        .align(Alignment.TopEnd)
        .arrives(0, shown)
        .padding(horizontal = Space.sm)
        .padding(top = Space.xxs)
        .elevation(Elevation.float, pill)
        .background(Palette.page, pill)
        .border(1.dp, Palette.line, pill)
        .padding(horizontal = Space.xxs),
    ) {
      for (l in Lang.entries) {
        Chip(if (l == Lang.ES) "Español" else "English", onClick = { onLang(l) }, on = lang == l)
      }
    }
    val page = legal
    if (page != null) LegalSheet(page, service, lang) { legal = null }
  }
}

object DoorLinks {
  /** The terms of service on Loro's own server, in the person's language (app/terms/page.tsx). */
  fun terms(lang: Lang): String = LegalPage.TERMS.path(lang)

  /** The privacy page on Loro's own server, in the person's language (app/privacy/page.tsx). */
  fun privacy(lang: Lang): String = LegalPage.PRIVACY.path(lang)
}
