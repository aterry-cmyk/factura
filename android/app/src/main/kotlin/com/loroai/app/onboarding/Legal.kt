package com.loroai.app.onboarding

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withLink
import com.loroai.app.data.Lang
import com.loroai.app.data.LoroService
import com.loroai.app.data.Words
import com.loroai.app.kit.Hairline
import com.loroai.app.kit.LoroIcon
import com.loroai.app.kit.LoroIconButton
import com.loroai.app.kit.LoroText
import com.loroai.app.kit.Palette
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

  /** The title above the page. */
  fun title(w: Words): String = when (this) {
    TERMS -> w("Términos", "Terms")
    PRIVACY -> w("Privacidad", "Privacy")
  }
}

object LegalWords {
  /** The three pieces of the line: the words before, between, and the two names that open a page. */
  fun before(w: Words): String = w("Al continuar aceptas los ", "By continuing you accept the ")
  fun terms(w: Words): String = w("Términos", "Terms")
  fun between(w: Words): String = w(" y la ", " and the ")
  fun privacy(w: Words): String = w("Política de privacidad", "Privacy Policy")

  /** The whole line, as it reads. */
  fun line(w: Words): String = before(w) + terms(w) + between(w) + privacy(w)
}

/**
 * "Al continuar aceptas los Términos y la Política de privacidad": the two names are underlined
 * and each opens its page.
 */
@Composable
internal fun LegalLine(w: Words, onOpen: (LegalPage) -> Unit, modifier: Modifier = Modifier) {
  val styles = TextLinkStyles(style = SpanStyle(color = Palette.ink, textDecoration = TextDecoration.Underline))
  val text = buildAnnotatedString {
    append(LegalWords.before(w))
    withLink(LinkAnnotation.Clickable("terms", styles) { onOpen(LegalPage.TERMS) }) { append(LegalWords.terms(w)) }
    append(LegalWords.between(w))
    withLink(LinkAnnotation.Clickable("privacy", styles) { onOpen(LegalPage.PRIVACY) }) { append(LegalWords.privacy(w)) }
  }
  Box(modifier.fillMaxWidth().heightIn(min = Sizes.tap), contentAlignment = Alignment.Center) {
    // Loro's caption style, with the two names underlined (LoroText draws plain words only).
    BasicText(text = text, style = TypeStyle.Caption.textStyle.copy(color = Palette.muted, textAlign = TextAlign.Center))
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
