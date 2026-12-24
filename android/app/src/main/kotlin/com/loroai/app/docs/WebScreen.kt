package com.loroai.app.docs

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import com.loroai.app.data.*
import com.loroai.app.kit.*

// One of Loro's web pages as a screen of the app: a small bar to get back, and the page under it,
// signed in as the same person. For the parts not rebuilt natively yet (a client's page, the
// estimator, prices, settings, the team, the account).

/**
 * @param path the web path, as the web app links to it: "/clients/<id>", "/settings#pagos",
 *   "/projects/new?from=<id>". (The kit's `WebPage` keeps the "?query" and "#part" as they are.)
 * @param title the bar's title: `WebTitles.title(path, w)`.
 * @param web `service.web` (null in previews, which show the path instead of a page).
 */
@Composable
fun WebScreen(path: String, title: String, web: WebSession?, lang: Lang, onClose: () -> Unit) {
  val w = Words(lang)
  // The phone's back button leaves the screen; while the page itself can go back, `WebPage`
  // (composed after this, so asked first) takes it instead.
  BackHandler { onClose() }
  Screen {
    Column(Modifier.fillMaxSize()) {
      BackBar(title, onBack = onClose, backLabel = w("Atrás", "Back"))
      Hairline()
      WebPage(path, web = web, lang = lang, modifier = Modifier.weight(1f).fillMaxWidth())
    }
  }
}
