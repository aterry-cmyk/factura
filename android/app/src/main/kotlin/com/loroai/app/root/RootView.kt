package com.loroai.app.root

import androidx.compose.animation.AnimatedContent
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import com.loroai.app.data.AppModel
import com.loroai.app.data.Phase
import com.loroai.app.data.Sample
import com.loroai.app.data.SampleService
import com.loroai.app.kit.Motion
import com.loroai.app.kit.Palette
import com.loroai.app.onboarding.SetupFlow
import com.loroai.app.onboarding.SignedOutFlow
import kotlinx.coroutines.launch

// The app itself: which screen shows when. Nothing here draws much; it decides and connects.

/** What the app shows. `demo` (test builds only) shows one screen with sample data instead. */
@Composable
fun LoroRoot(app: AppModel, demo: String? = null) {
  if (demo != null) {
    val sample = remember { AppModel(service = SampleService(), me = Sample.me) }
    DemoScreen(name = demo, app = sample)
  } else {
    RootView(app)
  }
}

private enum class World { Loading, Offline, SignedOut, Setup, Main }

/** Signed out, setting up, or in: one of three worlds, crossfading between them. */
@Composable
fun RootView(app: AppModel) {
  val scope = rememberCoroutineScope()
  // True while the business questions are on screen, so finishing them isn't cut short when the
  // server marks the account ready at the save step.
  var inSetup by remember { mutableStateOf(false) }
  LaunchedEffect(app) { app.refresh() }

  val world = when (app.phase) {
    Phase.Loading -> World.Loading
    Phase.Offline -> World.Offline
    Phase.SignedOut -> World.SignedOut
    Phase.Setup -> World.Setup
    Phase.Ready -> if (inSetup) World.Setup else World.Main
  }
  Box(Modifier.fillMaxSize().background(Palette.page)) {
    AnimatedContent(targetState = world, transitionSpec = { Motion.fade() }, label = "world") { w ->
      when (w) {
        World.Loading -> Splash()
        World.Offline -> Offline(app.lang) { scope.launch { app.refresh() } }
        World.SignedOut -> SignedOutFlow(app = app, onSignedIn = { scope.launch { app.refresh() } })
        World.Setup -> {
          LaunchedEffect(Unit) { inSetup = true }
          SetupFlow(app = app, onDone = {
            inSetup = false
            scope.launch { app.refresh() }
          })
        }
        World.Main -> MainView(app)
      }
    }
  }
}
