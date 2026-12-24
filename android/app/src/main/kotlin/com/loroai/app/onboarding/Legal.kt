package com.loroai.app.onboarding

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.sizeIn
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextDecoration
import com.loroai.app.data.Lang
import com.loroai.app.data.LoroService
import com.loroai.app.data.Words
import com.loroai.app.kit.Hairline
import com.loroai.app.kit.LoroIcon
import com.loroai.app.kit.LoroIconButton
import com.loroai.app.kit.LoroText
import com.loroai.app.kit.Palette
import com.loroai.app.kit.Pressable
import com.loroai.app.kit.Sizes
import com.loroai.app.kit.Space
import com.loroai.app.kit.TypeStyle
import com.loroai.app.kit.WebPage

// The legal line under the first screen's buttons and on the sign-up's last question, and the two
// pages it opens. Both pages are Loro's own (app/terms, app/privacy), shown inside the app.

/** One of the two pages the legal line opens. */
enum class LegalPage {
  TERMS, PRIVACY;

  /** The page on Loro's own server, in the person's language. */
  fun path(lang: Lang): String = when (this) {
    TERMS -> if (lang == Lang.ES) "/terms" else "/terms?lang=en"
    PRIVACY -> if (lang == Lang.ES) "/privacy" else "/privacy?lang=en"
  }

  /** The words that are the link, inside the sentence. */
  fun linkWords(w: Words): String = when (this) {
    TERMS -> w("Términos", "Terms")
    PRIVACY -> w("Política de privacidad", "Privacy Policy")
  }

  /** The title above the page. */
  fun title(w: Words): String = when (this) {
    TERMS -> w("Términos", "Terms")
    PRIVACY -> w("Privacidad", "Privacy")
  }
}

object LegalWords {
  /** The start of the sentence; the two names that open a page follow it. */
  fun before(w: Words): String = w("Al continuar aceptas los", "By continuing you accept the")
  fun between(w: Words): String = w("y la", "and the")

  /** The whole line, as it reads. */
  fun line(w: Words): String = before(w) + " " + LegalPage.TERMS.linkWords(w) + " " + between(w) + " " + LegalPage.PRIVACY.linkWords(w)
}

/**
 * "Al continuar aceptas los Términos y la Política de privacidad", each name opening its page.
 * Two rows on purpose: the sentence's start, then the two links side by side, so each link is a
 * full tap tall and wide instead of a few underlined letters in the middle of a paragraph.
 */
@Composable
internal fun LegalLine(w: Words, onOpen: (LegalPage) -> Unit, modifier: Modifier = Modifier) {
  // The first row sits in the air the links already carry above their words.
  Column(modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(-Space.sm)) {
    LoroText(LegalWords.before(w), TypeStyle.Caption, Palette.muted, maxLines = 1, shrink = true)
    Row(verticalAlignment = Alignment.CenterVertically) {
      LegalLink(LegalPage.TERMS, w, onOpen)
      LoroText(LegalWords.between(w), TypeStyle.Caption, Palette.muted, modifier = Modifier.padding(horizontal = Space.xxs), maxLines = 1)
      LegalLink(LegalPage.PRIVACY, w, onOpen)
    }
  }
}

/** One of the two names: underlined, and a full tap tall and wide. */
@Composable
private fun LegalLink(page: LegalPage, w: Words, onOpen: (LegalPage) -> Unit) {
  Pressable(onClick = { onOpen(page) }, amount = 0.98f, modifier = Modifier.sizeIn(minWidth = Sizes.tap, minHeight = Sizes.tap)) {
    // Loro's caption style, underlined (LoroText draws plain words only).
    BasicText(text = page.linkWords(w), style = TypeStyle.Caption.textStyle.copy(color = Palette.ink, textDecoration = TextDecoration.Underline), maxLines = 1)
  }
}

/** One of Loro's legal pages, laid over the screen with a way to close it. */
@Composable
internal fun LegalSheet(page: LegalPage, service: LoroService, lang: Lang, close: () -> Unit) {
  val w = Words(lang)
  BackHandler(onBack = close)
  // The empty pointer handler keeps taps from reaching the buttons underneath.
  Column(Modifier.fillMaxSize().background(Palette.page).pointerInput(Unit) {}) {
    Row(
      modifier = Modifier.fillMaxWidth().padding(horizontal = Space.screen, vertical = Space.sm),
      verticalAlignment = Alignment.CenterVertically,
      horizontalArrangement = Arrangement.spacedBy(Space.xs),
    ) {
      LoroText(page.title(w), TypeStyle.Title, modifier = Modifier.weight(1f).semantics { heading() }, maxLines = 1, shrink = true)
      LoroIconButton(LoroIcon.Close, label = w("Cerrar", "Close"), onClick = close)
    }
    Hairline()
    Box(Modifier.weight(1f).fillMaxWidth()) {
      WebPage(page.path(lang), web = service.web, lang = lang)
    }
  }
}
