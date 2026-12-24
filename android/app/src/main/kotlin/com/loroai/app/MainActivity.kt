package com.loroai.app

import android.content.Intent
import android.media.AudioManager
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import com.loroai.app.kit.LoroTheme
import com.loroai.app.root.AppLink
import com.loroai.app.root.LinkCenter
import com.loroai.app.root.LoroRoot

class MainActivity : ComponentActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    // The volume buttons change Loro's voice, not the ringer.
    volumeControlStream = AudioManager.STREAM_MUSIC
    // Test builds only: `--es LoroScreen <name>` shows one screen with sample data (how the GitHub
    // build takes its pictures), and `--ez LoroDark true` draws it in dark mode.
    val demo = if (BuildConfig.DEBUG) intent?.getStringExtra("LoroScreen") else null
    val dark = if (BuildConfig.DEBUG && intent?.hasExtra("LoroDark") == true) intent.getBooleanExtra("LoroDark", false) else null
    if (savedInstanceState == null) openLink(intent)
    val model = (application as LoroApp).model
    setContent {
      if (dark != null) {
        LoroTheme(dark = dark) { LoroRoot(app = model, demo = demo) }
      } else {
        LoroTheme { LoroRoot(app = model, demo = demo) }
      }
    }
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    openLink(intent)
  }

  /** `loroai://open/<path>` opens that place inside the app. */
  private fun openLink(intent: Intent?) {
    val data = intent?.data ?: return
    AppLink.pathOf(data.scheme, data.host, data.path)?.let { LinkCenter.openPath = it }
  }
}
