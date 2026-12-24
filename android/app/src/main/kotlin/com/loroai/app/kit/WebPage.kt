package com.loroai.app.kit

import android.annotation.SuppressLint
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.webkit.CookieManager
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import com.loroai.app.data.Lang
import com.loroai.app.data.LoroApi
import com.loroai.app.data.WebSession
import com.loroai.app.data.Words

// One of Loro's existing web pages, shown inside the app and signed in as the same person. Used for
// the parts of Loro that aren't rebuilt natively yet (projects, the estimator, settings…).
// The site hides its own top bar and tabs when it sees the app's name in the browser signature.

object WebAddress {
  /** The full address of a web path, keeping any "?query" and "#part" as they are. */
  fun of(path: String, base: String): String = base.trimEnd('/') + (if (path.startsWith("/")) path else "/$path")

  /** True when a link stays inside Loro's own site (anything else opens outside the app). */
  fun inside(url: String, base: String): Boolean {
    val host = Uri.parse(base).host ?: return false
    val u = Uri.parse(url)
    return (u.scheme == "https" || u.scheme == "http") && u.host == host
  }
}

@SuppressLint("SetJavaScriptEnabled")
@Composable
fun WebPage(path: String, web: WebSession?, lang: Lang = Lang.ES, modifier: Modifier = Modifier) {
  val w = Words(lang)
  var loading by remember(path) { mutableStateOf(true) }
  var failed by remember(path) { mutableStateOf(false) }
  var reload by remember { mutableIntStateOf(0) }
  var view by remember { mutableStateOf<WebView?>(null) }
  var picking by remember { mutableStateOf<ValueCallback<Array<Uri>>?>(null) }
  // Choosing a file for a page (a logo, a job photo).
  val picker = rememberLauncherForActivityResult(ActivityResultContracts.GetMultipleContents()) { uris ->
    picking?.onReceiveValue(uris.toTypedArray())
    picking = null
  }
  BackHandler(enabled = view?.canGoBack() == true) { view?.goBack() }

  Box(modifier.fillMaxSize().background(Palette.page), contentAlignment = Alignment.Center) {
    if (web == null) {
      // Previews have no server.
      Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(Space.sm)) {
        LoroGlyph(LoroIcon.Globe, tint = Palette.muted, size = 28.dp)
        LoroText(path, TypeStyle.Support, Palette.muted)
      }
    } else {
      WebSurface(path, web, reload, loading || failed, { loading = it }, { failed = it }, { view = it }, { view }, { picking }, { picking = it }, { picker.launch(it) })
    }
    if (failed) {
      Column(
        modifier = Modifier.padding(Space.xl),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(Space.md),
      ) {
        Mascot(LoroMood.Sorry, size = 120.dp)
        LoroText(w("No se pudo abrir esta página.", "This page couldn't be opened."), TypeStyle.Body, Palette.muted, align = TextAlign.Center)
        LoroButton(w("Intentar otra vez", "Try again"), onClick = {
          failed = false
          loading = true
          reload += 1
        }, kind = ButtonKind.Quiet, size = ButtonSize.Regular, fill = false)
      }
    } else if (loading) {
      LoroSpinner()
    }
  }
}

@SuppressLint("SetJavaScriptEnabled")
@Composable
private fun WebSurface(
  path: String,
  web: WebSession,
  reload: Int,
  hidden: Boolean,
  onLoading: (Boolean) -> Unit,
  onFailed: (Boolean) -> Unit,
  setView: (WebView?) -> Unit,
  getView: () -> WebView?,
  getPicking: () -> ValueCallback<Array<Uri>>?,
  setPicking: (ValueCallback<Array<Uri>>?) -> Unit,
  launchPicker: (String) -> Unit,
) {
  key(path, reload) {
    AndroidView(
      modifier = Modifier.fillMaxSize().alpha(if (hidden) 0f else 1f),
      factory = { context ->
        WebView(context).apply {
          settings.javaScriptEnabled = true
          settings.domStorageEnabled = true
          settings.userAgentString = settings.userAgentString + " " + LoroApi.USER_AGENT
          setBackgroundColor(0)
          val cookies = CookieManager.getInstance()
          cookies.setAcceptCookie(true)
          // The page loads once the sign-in cookie is in place.
          val token = web.sessionCookie
          if (!token.isNullOrEmpty()) {
            cookies.setCookie(web.base, "${LoroApi.COOKIE}=$token; Path=/; Secure; HttpOnly; SameSite=Lax")
          }
          webViewClient = object : WebViewClient() {
            override fun onPageStarted(v: WebView?, url: String?, favicon: Bitmap?) {
              onLoading(true)
            }
            override fun onPageFinished(v: WebView?, url: String?) {
              onLoading(false)
            }
            override fun onReceivedError(v: WebView?, request: WebResourceRequest?, error: WebResourceError?) {
              if (request?.isForMainFrame == true) {
                onLoading(false)
                onFailed(true)
              }
            }
            override fun shouldOverrideUrlLoading(v: WebView?, request: WebResourceRequest?): Boolean {
              val url = request?.url?.toString() ?: return false
              if (WebAddress.inside(url, web.base)) return false
              // WhatsApp, a phone number, an email, another site: outside the app.
              return try {
                context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                true
              } catch (_: Exception) {
                true
              }
            }
          }
          webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(v: WebView?, callback: ValueCallback<Array<Uri>>?, params: FileChooserParams?): Boolean {
              getPicking()?.onReceiveValue(null)
              setPicking(callback)
              val type = params?.acceptTypes?.firstOrNull { it.isNotBlank() } ?: "*/*"
              return try {
                launchPicker(if (type.contains("/")) type else "*/*")
                true
              } catch (_: Exception) {
                setPicking(null)
                false
              }
            }
          }
          loadUrl(WebAddress.of(path, web.base))
          setView(this)
        }
      },
      onRelease = {
        it.stopLoading()
        it.destroy()
        if (getView() === it) setView(null)
      },
    )
  }
}
