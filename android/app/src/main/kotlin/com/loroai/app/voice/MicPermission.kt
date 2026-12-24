package com.loroai.app.voice

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext
import androidx.core.content.ContextCompat
import kotlinx.coroutines.CompletableDeferred

/** The question in flight, if Android's permission sheet is up. */
private class MicQuestion {
  var waiting: CompletableDeferred<Boolean>? = null
}

/** True when the app may already use the microphone. */
fun micPermissionGranted(context: Context): Boolean = try {
  ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
} catch (_: Throwable) {
  false
}

/**
 * Something the voice engine can call to ask for the microphone: it shows Android's own
 * permission sheet and answers true when the person allows it. Give it to the engine:
 * `engine.askMicPermission = rememberMicPermissionAsker()`.
 */
@Composable
fun rememberMicPermissionAsker(): suspend () -> Boolean {
  val context = LocalContext.current
  val question = remember { MicQuestion() }
  val launcher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
    val waiting = question.waiting
    question.waiting = null
    waiting?.complete(granted)
  }
  return remember(context, launcher) {
    val ask: suspend () -> Boolean = {
      if (micPermissionGranted(context)) {
        true
      } else {
        // Only one sheet at a time: an earlier question that never got its answer counts as "no".
        question.waiting?.complete(false)
        val answer = CompletableDeferred<Boolean>()
        question.waiting = answer
        try {
          launcher.launch(Manifest.permission.RECORD_AUDIO)
        } catch (_: Throwable) {
          question.waiting = null
          answer.complete(false)
        }
        answer.await()
      }
    }
    ask
  }
}
