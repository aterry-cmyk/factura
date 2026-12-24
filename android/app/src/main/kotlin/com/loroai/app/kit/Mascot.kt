package com.loroai.app.kit

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.loroai.app.R
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.sin

// Loro himself. The same felt parrot as everywhere else in the brand: his pictures are never
// redrawn or replaced, only moved. He breathes, sways, blinks and leans in, and each mood changes
// how he moves, so he reads as alive without a different animation on every screen.
// The movement is the iPhone app's, number for number (native/…/Components/Mascot.swift).

/** What Loro is doing or feeling right now. */
sealed class LoroMood {
  /** Nothing going on: breathing, the odd look around. */
  data object Idle : LoroMood()
  /** Saying hello: a small happy bounce. */
  data object Hello : LoroMood()
  /** Waiting for an answer he cares about: leaning in a little. */
  data object Attentive : LoroMood()
  /** A question he's curious about: head to one side. */
  data object Curious : LoroMood()
  /** Good news: quick little hops. */
  data object Excited : LoroMood()
  /** The microphone is open: still, leaning toward you. */
  data object Listening : LoroMood()
  /** Working something out: slow rock from side to side. */
  data object Thinking : LoroMood()
  /** His voice is playing. `level` is how loud, 0 to 1. */
  data class Talking(val level: Double) : LoroMood()
  /** Something went well. */
  data object Celebrating : LoroMood()
  /** Something went wrong. */
  data object Sorry : LoroMood()

  /** Which of his pictures to show. */
  internal val pose: Int
    get() = when (this) {
      Thinking -> R.drawable.loro_escribe
      Celebrating, Excited -> R.drawable.loro_pagada
      else -> R.drawable.loro_hola
    }
}

/** Where every part of him is at one moment. */
data class MascotPose(
  val breath: Double = 0.0,
  val tilt: Double = 0.0,
  val lean: Double = 0.0,
  val lift: Double = 0.0,
  val blink: Double = 0.0,
  val beakOpen: Boolean = false,
)

object MascotMotion {
  /** A smooth 0→1→0 bump centred on `at`. */
  fun bump(x: Double, at: Double, width: Double): Double {
    val d = abs(x - at) / (width / 2)
    return if (d >= 1) 0.0 else (cos(d * PI) + 1) / 2
  }

  /** Where every part of him is at time `t` (seconds). Pure, so a moment can be drawn again exactly. */
  fun pose(mood: LoroMood, t: Double): MascotPose {
    var breath = (sin(t * 2 * PI / 3.4) + 1) / 2
    // He blinks about every four seconds, sometimes twice.
    val cycle = t % 4.3
    val b1 = bump(cycle, 0.6, 0.16)
    val b2 = if ((t / 4.3).toInt() % 3 == 0) bump(cycle, 0.95, 0.14) else 0.0
    var blink = max(b1, b2)
    val sway = sin(t * 2 * PI / 5.2)
    var tilt = 0.0
    var lean = 0.0
    var lift = 0.0
    var beak = false
    when (mood) {
      LoroMood.Idle -> {
        tilt = sway * 1.4
        // Every so often he looks to one side and back.
        tilt += bump(t % 9.0, 6.2, 1.6) * -4
      }
      LoroMood.Hello -> {
        tilt = sway * 2 + sin(t * 2 * PI / 0.9) * 1.2
        lift = abs(sin(t * 2 * PI / 1.8)) * 0.018
      }
      LoroMood.Attentive -> {
        tilt = 2.5 + sway * 0.8
        lean = 0.01
      }
      LoroMood.Curious -> tilt = -6 + sin(t * 2 * PI / 4.0) * 1.5
      LoroMood.Excited -> {
        lift = abs(sin(t * 2 * PI / 0.75)) * 0.04
        tilt = sin(t * 2 * PI / 1.5) * 2.5
      }
      LoroMood.Listening -> {
        tilt = 4 + sin(t * 2 * PI / 6.0) * 0.6
        lean = 0.015
        breath *= 0.6
      }
      LoroMood.Thinking -> tilt = sin(t * 2 * PI / 2.6) * 3.2
      is LoroMood.Talking -> {
        val l = mood.level.coerceIn(0.0, 1.0)
        lift = l * 0.022
        tilt = sin(t * 2 * PI / 1.1) * (0.8 + l * 2.2)
        breath = l
        // His beak opens on the loud parts of his own voice, at the pace of syllables.
        beak = l > 0.18 && sin(t * 2 * PI * 5.2) + 0.6 * sin(t * 2 * PI * 3.1) > -0.1
      }
      LoroMood.Celebrating -> {
        lift = abs(sin(t * 2 * PI / 0.62)) * 0.07
        tilt = sin(t * 2 * PI / 1.24) * 5
      }
      LoroMood.Sorry -> {
        tilt = -3.0
        breath *= 0.5
        blink = max(blink, 0.35)
      }
    }
    return MascotPose(breath, tilt, lean, lift, blink, beak)
  }
}

/**
 * Loro, alive. Give him the mood that fits what is happening. [frozenAt] holds him at one moment
 * (for pictures and tests); with the phone set to remove animations he stands still.
 */
@Composable
fun Mascot(mood: LoroMood = LoroMood.Idle, size: Dp = 160.dp, modifier: Modifier = Modifier, frozenAt: Double? = null) {
  val still = LocalReduceMotion.current
  var now by remember { mutableDoubleStateOf(frozenAt ?: 0.0) }
  if (frozenAt == null && !still) {
    LaunchedEffect(Unit) {
      val start = withFrameNanos { it }
      while (true) {
        withFrameNanos { now = (it - start) / 1_000_000_000.0 }
      }
    }
  }
  val m = MascotMotion.pose(mood, frozenAt ?: if (still) 0.0 else now)
  Box(modifier.size(size).clearAndSetSemantics {}, contentAlignment = Alignment.Center) {
    // His shadow stays on the ground and tightens when he hops.
    Canvas(Modifier.size(size)) {
      val w = this.size.width * 0.42f * (1f - m.lift.toFloat() * 0.9f)
      val h = this.size.width * 0.055f
      val cx = this.size.width / 2f
      val cy = this.size.height / 2f + this.size.width * 0.435f
      drawOval(
        brush = Brush.radialGradient(listOf(Palette.forest.copy(alpha = 0.16f), Color.Transparent), center = Offset(cx, cy), radius = w / 2f),
        topLeft = Offset(cx - w / 2f, cy - h / 2f),
        size = Size(w, h),
      )
    }
    Box(
      Modifier
        .size(size)
        .graphicsLayer {
          rotationZ = m.tilt.toFloat()
          transformOrigin = TransformOrigin(0.5f, 0.9f)
          translationX = (m.lean * this.size.width).toFloat()
          translationY = (-m.lift * this.size.width).toFloat()
        }
        // Breathing: taller and a touch narrower, from the feet.
        .graphicsLayer {
          scaleX = (1 - m.breath * 0.012).toFloat()
          scaleY = (1 + m.breath * 0.02).toFloat()
          transformOrigin = TransformOrigin(0.5f, 1f)
        },
    ) {
      Image(
        painter = painterResource(if (m.beakOpen) R.drawable.loro_habla else mood.pose),
        contentDescription = null,
        modifier = Modifier.size(size),
        contentScale = ContentScale.Fit,
        filterQuality = FilterQuality.High,
      )
      if (mood.pose == R.drawable.loro_hola && !m.beakOpen && m.blink > 0.02) {
        // A blink: his own green closing over the eye for an instant.
        Canvas(Modifier.size(size)) {
          val s = this.size.width
          val w = s * 0.082f
          val h = s * 0.082f * m.blink.toFloat()
          val cx = s * (350f / 720f)
          val cy = s * (235f / 720f) - s * 0.041f * (1f - m.blink.toFloat())
          drawOval(Color(0xFF53B91F), topLeft = Offset(cx - w / 2f, cy - h / 2f), size = Size(w, h))
        }
      }
    }
  }
}

/** Loro in a round frame, the way he appears beside a question or at the top of Home. */
@Composable
fun MascotBadge(mood: LoroMood = LoroMood.Idle, diameter: Dp = 120.dp, modifier: Modifier = Modifier, frozenAt: Double? = null) {
  val ring = max(3f, diameter.value * 0.035f).dp
  Box(
    modifier = modifier
      .size(diameter)
      .elevation(Elevation.card, CircleShape)
      .clip(CircleShape)
      .background(Palette.sun)
      .background(Brush.radialGradient(listOf(Color.White.copy(alpha = 0.55f), Color.Transparent), center = Offset.Unspecified))
      .border(ring, Palette.surface, CircleShape),
    contentAlignment = Alignment.Center,
  ) {
    Mascot(mood, size = diameter * 0.86f, modifier = Modifier.offset(y = diameter * 0.03f), frozenAt = frozenAt)
  }
}
