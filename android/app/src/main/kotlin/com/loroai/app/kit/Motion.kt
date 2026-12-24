package com.loroai.app.kit

import android.os.Build
import android.provider.Settings
import android.view.HapticFeedbackConstants
import android.view.View
import androidx.compose.animation.ContentTransform
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.core.FiniteAnimationSpec
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.togetherWith
import androidx.compose.runtime.Composable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.unit.dp

// One motion language. Every animation in the app uses one of these; nothing sets its own timing.
// The springs are the iPhone app's (response, damping) turned into Compose's (stiffness, damping).

object Motion {
  /** A finger going down or up on a control. */
  fun <T> press(): FiniteAnimationSpec<T> = spring(dampingRatio = 0.72f, stiffness = 816f)
  /** Small state changes: a tick, a chip turning on, a field taking focus. */
  fun <T> quick(): FiniteAnimationSpec<T> = spring(dampingRatio = 0.85f, stiffness = 439f)
  /** Things arriving or leaving: steps, cards, messages, sheets. */
  fun <T> move(): FiniteAnimationSpec<T> = spring(dampingRatio = 0.86f, stiffness = 224f)
  /** Loro himself and celebrations: a little bounce. */
  fun <T> lively(): FiniteAnimationSpec<T> = spring(dampingRatio = 0.62f, stiffness = 158f)
  /** What everything becomes when the phone asks for less motion: a short fade. */
  fun <T> calm(): FiniteAnimationSpec<T> = tween(150)
  /** The gap, in milliseconds, between one item arriving and the next. */
  const val STAGGER_MS = 45

  /** A step or card arriving from the right and leaving to the left (or the mirror, going back). */
  fun step(forward: Boolean = true): ContentTransform =
    if (forward) {
      (slideInHorizontally(move()) { it } + fadeIn(move())) togetherWith (slideOutHorizontally(move()) { -it } + fadeOut(move()))
    } else {
      (slideInHorizontally(move()) { -it } + fadeIn(move())) togetherWith (slideOutHorizontally(move()) { it } + fadeOut(move()))
    }

  /** One thing fading into another. */
  fun fade(): ContentTransform = fadeIn(move()) togetherWith fadeOut(move())

  /** A message or row rising into place. */
  fun riseIn(): EnterTransition = slideInVertically(move()) { it / 3 } + fadeIn(move())
  fun riseOut(): ExitTransition = slideOutVertically(move()) { it / 3 } + fadeOut(move())
  /** Something popping in: a tick, Loro's reaction. */
  fun popIn(): EnterTransition = scaleIn(lively(), initialScale = 0.82f) + fadeIn(quick())
  fun popOut(): ExitTransition = scaleOut(quick(), targetScale = 0.82f) + fadeOut(quick())
}

/** True when the phone is set to remove animations. Endless decoration must stop when this is true. */
val LocalReduceMotion = compositionLocalOf { false }

@Composable
internal fun systemReduceMotion(): Boolean {
  val context = LocalContext.current
  return remember(context) {
    Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f
  }
}

/** Rises in after `index` beats, for lists that arrive one by one. */
fun Modifier.arrives(index: Int, shown: Boolean): Modifier = composed {
  val reduce = LocalReduceMotion.current
  val amount by animateFloatAsState(
    targetValue = if (shown) 1f else 0f,
    animationSpec = if (reduce) tween(150) else tween(durationMillis = 380, delayMillis = index * Motion.STAGGER_MS),
    label = "arrives",
  )
  val lift = with(LocalDensity.current) { 12.dp.toPx() }
  graphicsLayer {
    alpha = amount
    translationY = (1f - amount) * lift
  }
}

// MARK: Haptics

/** The feel of the app in the hand. One call per meaning, so the same thing always feels the same. */
class Haptics(private val view: View?) {
  /** A control was pressed. */
  fun tap() = perform(HapticFeedbackConstants.VIRTUAL_KEY)
  /** A choice was made: a chip, a tab, a step forward. */
  fun select() = perform(HapticFeedbackConstants.CLOCK_TICK)
  /** The microphone opened or closed. */
  fun mic() = perform(HapticFeedbackConstants.KEYBOARD_TAP)
  /** Something finished well: saved, sent, paid. */
  fun success() = perform(if (Build.VERSION.SDK_INT >= 30) HapticFeedbackConstants.CONFIRM else HapticFeedbackConstants.VIRTUAL_KEY)
  /** Something needs attention. */
  fun warning() = perform(if (Build.VERSION.SDK_INT >= 30) HapticFeedbackConstants.REJECT else HapticFeedbackConstants.LONG_PRESS)
  fun error() = perform(if (Build.VERSION.SDK_INT >= 30) HapticFeedbackConstants.REJECT else HapticFeedbackConstants.LONG_PRESS)

  private fun perform(kind: Int) {
    try {
      view?.performHapticFeedback(kind)
    } catch (_: Throwable) {
      // A phone without a vibration motor: nothing to do.
    }
  }
}

@Composable
fun rememberHaptics(): Haptics {
  val view = LocalView.current
  return remember(view) { Haptics(view) }
}
