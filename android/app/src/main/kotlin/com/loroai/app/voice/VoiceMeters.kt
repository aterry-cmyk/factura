package com.loroai.app.voice

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.dp
import com.loroai.app.kit.LocalReduceMotion
import com.loroai.app.kit.Palette

// Sound, drawn: the rings around Loro, the bars under him, and the dots while he thinks.
// The arithmetic is in VoiceShapes (VoiceState.kt), the same numbers as the iPhone app.

/**
 * The seconds since this first appeared, read while drawing so only the drawing repeats.
 * Held at [frozenAt] for pictures; held still when the phone asks for less motion.
 */
@Composable
private fun rememberSeconds(frozenAt: Double?): () -> Double {
  val still = LocalReduceMotion.current
  var now by remember { mutableStateOf(0.0) }
  if (frozenAt == null && !still) {
    LaunchedEffect(Unit) {
      val start = withFrameNanos { it }
      while (true) {
        withFrameNanos { now = (it - start) / 1_000_000_000.0 }
      }
    }
  }
  return { frozenAt ?: if (still) 0.0 else now }
}

/** Soft rings around Loro that swell with the voice in the air. */
@Composable
internal fun Rings(level: Double, open: Boolean, speaking: Boolean, frozenAt: Double?, modifier: Modifier = Modifier) {
  val seconds = rememberSeconds(frozenAt)
  val active = open || speaking
  val tint = if (speaking) Palette.leaf else Palette.sun
  val centre = Palette.sunSoft
  Canvas(modifier.clearAndSetSemantics {}) {
    val t = seconds()
    val base = VoiceShapes.ringBase(active, level)
    val radius = size.minDimension / 2f
    for (i in 0 until 3) {
      val phase = VoiceShapes.ringPhase(t, i)
      val alpha = VoiceShapes.ringAlpha(active, base, phase).toFloat()
      if (alpha > 0f) {
        drawCircle(color = tint.copy(alpha = alpha), radius = radius * VoiceShapes.ringScale(base, phase).toFloat())
      }
    }
    drawCircle(color = centre, radius = radius * 0.78f)
  }
}

/** Bars that move with the voice. */
@Composable
internal fun Waveform(level: Double, tint: Color, frozenAt: Double?, modifier: Modifier = Modifier) {
  val seconds = rememberSeconds(frozenAt)
  val bar = 3.dp
  val gap = 3.dp
  val wide = bar * VoiceShapes.BARS + gap * (VoiceShapes.BARS - 1)
  Canvas(modifier.width(wide).height(32.dp).clearAndSetSemantics {}) {
    val t = seconds()
    val w = bar.toPx()
    val step = w + gap.toPx()
    for (i in 0 until VoiceShapes.BARS) {
      val h = VoiceShapes.barHeight(i, t, level).dp.toPx()
      drawRoundRect(
        color = tint,
        topLeft = Offset(i * step, (size.height - h) / 2f),
        size = Size(w, h),
        cornerRadius = CornerRadius(w / 2f, w / 2f),
      )
    }
  }
}

/** Three dots taking turns: Loro is working on it. */
@Composable
internal fun ThinkingDots(frozenAt: Double?, modifier: Modifier = Modifier) {
  val seconds = rememberSeconds(frozenAt)
  val tint = Palette.sunDeep
  val dot = 9.dp
  val gap = 6.dp
  Canvas(modifier.size(width = dot * 3 + gap * 2 + dot, height = 32.dp).clearAndSetSemantics {}) {
    val t = seconds()
    val d = dot.toPx()
    val step = d + gap.toPx()
    // Half a dot of room on each side, for the dot that is at its biggest.
    val first = d
    for (i in 0 until 3) {
      val p = VoiceShapes.dotPulse(i, t).toFloat()
      drawCircle(
        color = tint.copy(alpha = 0.45f + 0.55f * p),
        radius = d / 2f * (0.7f + 0.5f * p),
        center = Offset(first + i * step, size.height / 2f),
      )
    }
  }
}
