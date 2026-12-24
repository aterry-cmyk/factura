package com.loroai.app.root

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.windowInsetsBottomHeight
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.loroai.app.data.Lang
import com.loroai.app.data.Words
import com.loroai.app.kit.LoroButton
import com.loroai.app.kit.LoroMood
import com.loroai.app.kit.LoroSpinner
import com.loroai.app.kit.LoroText
import com.loroai.app.kit.Mascot
import com.loroai.app.kit.Palette
import com.loroai.app.kit.Screen
import com.loroai.app.kit.Space
import com.loroai.app.kit.Tab
import com.loroai.app.kit.TabBar
import com.loroai.app.kit.TypeStyle

/** Loro breathing while the app finds out who's here. */
@Composable
fun Splash() {
  Screen {
    Column(
      modifier = Modifier.fillMaxSize(),
      horizontalAlignment = Alignment.CenterHorizontally,
      verticalArrangement = Arrangement.spacedBy(Space.lg, Alignment.CenterVertically),
    ) {
      Mascot(LoroMood.Idle, size = 150.dp)
      LoroSpinner()
    }
  }
}

/** The server couldn't be reached at launch. */
@Composable
fun Offline(lang: Lang, retry: () -> Unit) {
  val w = Words(lang)
  Screen {
    Column(
      modifier = Modifier.fillMaxSize().padding(horizontal = Space.screen).padding(bottom = Space.md),
      horizontalAlignment = Alignment.CenterHorizontally,
    ) {
      Spacer(Modifier.weight(1f))
      Mascot(LoroMood.Sorry, size = 150.dp)
      Spacer(Modifier.padding(top = Space.lg))
      LoroText(w("No hay conexión", "No connection"), TypeStyle.Title, align = TextAlign.Center)
      Spacer(Modifier.padding(top = Space.xs))
      LoroText(w("Revisa tu internet e intenta otra vez.", "Check your internet and try again."), TypeStyle.Body, Palette.muted, align = TextAlign.Center)
      Spacer(Modifier.weight(1f))
      LoroButton(w("Intentar otra vez", "Try again"), onClick = retry)
    }
  }
}

/**
 * A tab's screen with the tab bar under it. The page colour runs up behind the status bar, the
 * tab bar's own colour runs down behind the system's navigation bar, and while the keyboard is up
 * the tab bar steps aside so the screen keeps its room.
 */
@Composable
fun TabScaffold(tab: Tab, onTab: (Tab) -> Unit, es: Boolean, content: @Composable () -> Unit) {
  val keyboardUp = WindowInsets.ime.getBottom(LocalDensity.current) > 0
  Column(Modifier.fillMaxSize().background(Palette.page)) {
    Box(
      Modifier
        .weight(1f)
        .fillMaxWidth()
        .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Top + WindowInsetsSides.Horizontal))
        // What is below the content (tab bar, navigation bar, keyboard) is dealt with here, not inside it.
        .consumeWindowInsets(WindowInsets.safeDrawing.only(WindowInsetsSides.Bottom)),
    ) {
      content()
    }
    if (keyboardUp) {
      Spacer(Modifier.windowInsetsBottomHeight(WindowInsets.ime))
    } else {
      Column(Modifier.fillMaxWidth().background(Palette.surface)) {
        TabBar(tab = tab, onTab = onTab, es = es)
        Spacer(Modifier.windowInsetsBottomHeight(WindowInsets.navigationBars))
      }
    }
  }
}
