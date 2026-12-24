package com.loroai.app.onboarding

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.wrapContentSize
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.imageResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.loroai.app.R
import com.loroai.app.data.Lang
import com.loroai.app.data.Words
import com.loroai.app.kit.LocalReduceMotion
import com.loroai.app.kit.LoroGlyph
import com.loroai.app.kit.LoroIcon
import com.loroai.app.kit.LoroText
import com.loroai.app.kit.Motion
import com.loroai.app.kit.Palette
import com.loroai.app.kit.PillTone
import com.loroai.app.kit.Radius
import com.loroai.app.kit.Space
import com.loroai.app.kit.StatusPill
import com.loroai.app.kit.TypeStyle
import kotlin.math.ceil
import kotlin.math.pow

// The moving picture at the top of the first screen: three columns of rounded tiles drifting slowly
// upward at different speeds, forever, fading into the page at the bottom. Half the tiles are Loro
// himself (his cut-out pictures on brand colours, never in a white box); the other half are small
// drawings of what he does: an invoice that got paid, a voice note, a message sent, money collected.
// Everything is placed from the clock alone, and a phone that asks for less motion gets the same
// collage standing still.

/** Which of his cut-out pictures a tile shows. */
internal enum class LoroPose { HOLA, HABLA, ESCRIBE, PAGADA }

/** The brand colour behind Loro on a tile. */
internal enum class TileTone { SUN, FOREST, LEAF_SOFT, SUN_SOFT }

/** One tile. `ratio` is its height as a multiple of the column's width. */
internal sealed class CollageTile(val ratio: Float) {
  data class Loro(val pose: LoroPose, val tone: TileTone) : CollageTile(1.16f)
  data object Invoice : CollageTile(1.3f)
  data object Estimate : CollageTile(1.3f)
  data object Voice : CollageTile(0.84f)
  data object Sent : CollageTile(0.6f)
  data object Collected : CollageTile(0.74f)
}

/**
 * A column: its tiles from the top, how fast it drifts (dp a second), and where its first tile
 * starts (in column widths; negative is above the top edge), so the columns never line up.
 */
internal class CollageColumn(val tiles: List<CollageTile>, val speed: Float, val start: Float)

/** The collage's numbers, with no drawing in them, so they can be checked. */
internal object CollageMath {
  val columns: List<CollageColumn> = listOf(
    CollageColumn(listOf(CollageTile.Loro(LoroPose.HOLA, TileTone.SUN), CollageTile.Invoice, CollageTile.Loro(LoroPose.ESCRIBE, TileTone.LEAF_SOFT), CollageTile.Sent), speed = 13f, start = -0.2f),
    CollageColumn(listOf(CollageTile.Voice, CollageTile.Loro(LoroPose.HABLA, TileTone.FOREST), CollageTile.Collected, CollageTile.Loro(LoroPose.HOLA, TileTone.SUN_SOFT)), speed = 20f, start = -0.48f),
    CollageColumn(listOf(CollageTile.Loro(LoroPose.ESCRIBE, TileTone.SUN_SOFT), CollageTile.Estimate, CollageTile.Loro(LoroPose.PAGADA, TileTone.FOREST), CollageTile.Voice), speed = 16f, start = -0.62f),
  )

  /** 0 → 1 as a tile arrives: each one a beat after the one before, easing out. Null age: nothing moves. */
  fun arrived(age: Double?, order: Int): Double {
    if (age == null) return 1.0
    val p = (age - minOf(order, 11) * (Motion.STAGGER_MS / 1000.0) * 1.4) / 0.5
    if (p >= 1) return 1.0
    if (p <= 0) return 0.0
    return 1 - (1 - p).pow(3)
  }

  /**
   * Where the collage has melted into the page, as shares of its height from the top: fully there
   * from `full`, starting to go at `sink`, gone by `gone`. A short collage (a small phone) gets a
   * shorter fade, so most of it is still at full strength.
   */
  fun fade(height: Float, topFade: Float, bottomClear: Float): Triple<Float, Float, Float> {
    val h = maxOf(height, 1f)
    val sinkBy = minOf(170f, h * 0.36f)
    val full = (minOf(topFade, h - sinkBy - 1f) / h).coerceIn(0f, 1f)
    val sink = ((h - sinkBy) / h).coerceIn(full, 1f)
    val gone = ((h - bottomClear) / h).coerceIn(sink, 1f)
    return Triple(full, sink, gone)
  }
}

/** The widest a column gets, so a big screen shows more tiles rather than giant ones. */
private val WIDEST = 150.dp

/** The width the product drawings are laid out at. */
private val DESIGN = 132.dp

@Composable
internal fun Collage(lang: Lang, modifier: Modifier = Modifier) {
  // The moment to hold still at: the one asked for (pictures), the start when the phone asks for
  // less motion, or none at all (the collage drifts).
  val fixed: Double? = LocalFrozenAt.current ?: if (LocalReduceMotion.current) 0.0 else null
  val still = fixed != null
  // Seconds since the collage appeared. Read only where tiles are placed, so a new frame moves
  // them without building the screen again.
  var now by remember { mutableDoubleStateOf(0.0) }
  if (!still) {
    LaunchedEffect(Unit) {
      val start = withFrameNanos { it }
      while (true) {
        withFrameNanos { now = (it - start) / 1_000_000_000.0 }
      }
    }
  }
  // His four pictures are read once and shared by every tile that shows them.
  val hola = ImageBitmap.imageResource(R.drawable.loro_hola)
  val habla = ImageBitmap.imageResource(R.drawable.loro_habla)
  val escribe = ImageBitmap.imageResource(R.drawable.loro_escribe)
  val pagada = ImageBitmap.imageResource(R.drawable.loro_pagada)
  val page = Palette.page
  val density = LocalDensity.current
  // The tiles are small drawings at a fixed size: the phone's text-size setting doesn't apply.
  CompositionLocalProvider(LocalDensity provides Density(density.density, 1f)) {
    BoxWithConstraints(modifier.clipToBounds().clearAndSetSemantics {}) {
      if (constraints.hasBoundedHeight && constraints.hasBoundedWidth && maxHeight > 1.dp) {
        val columns = CollageMath.columns
        val count = columns.size
        val gap = Space.sm
        val width = minOf(WIDEST, (maxWidth - gap * (count + 1)) / count)
        val left = (maxWidth - width * count - gap * (count - 1)) / 2
        val tall = maxHeight
        columns.forEachIndexed { c, column ->
          var loop = 0.dp
          for (tile in column.tiles) loop += width * tile.ratio + gap
          val whole = loop
          val copies = ceil(tall / whole).toInt() + 2
          for (copy in 0 until copies) {
            var above = 0.dp
            column.tiles.forEachIndexed { i, tile ->
              val top = above
              val order = c + i * count + copy * 4
              val picture = when ((tile as? CollageTile.Loro)?.pose) {
                LoroPose.HOLA -> hola
                LoroPose.HABLA -> habla
                LoroPose.ESCRIBE -> escribe
                LoroPose.PAGADA -> pagada
                null -> null
              }
              CollageTileView(
                tile = tile, width = width, lang = lang, picture = picture,
                modifier = Modifier
                  .offset(x = left + (width + gap) * c)
                  .graphicsLayer {
                    val t = fixed ?: now
                    val loopPx = whole.toPx()
                    val drift = ((t * column.speed.dp.toPx()) % loopPx).toFloat()
                    translationY = (width * column.start).toPx() - drift + copy * loopPx + top.toPx()
                    val shown = CollageMath.arrived(if (still) null else t, order).toFloat()
                    alpha = shown
                    scaleX = 0.84f + 0.16f * shown
                    scaleY = 0.84f + 0.16f * shown
                  },
              )
              above += width * tile.ratio + gap
            }
          }
        }
        // Into the page at the bottom, where the headline starts, and a little at the top, so the
        // language choice sits on a clean page while the tiles rise away behind it.
        val (full, sink, gone) = CollageMath.fade(tall.value, Space.md.value, Space.xl.value)
        val clear = page.copy(alpha = 0f)
        Box(
          Modifier.fillMaxSize().background(
            Brush.verticalGradient(0f to page, full to clear, sink to clear, gone to page, 1f to page),
          ),
        )
      }
    }
  }
}

/**
 * One tile at the column's width: a brand-coloured rounded square with Loro on it, or a small
 * drawing of the product. The drawings are laid out at one fixed size and scaled to fit, so they
 * look the same on every phone.
 */
@Composable
private fun CollageTileView(tile: CollageTile, width: Dp, lang: Lang, picture: ImageBitmap?, modifier: Modifier) {
  val height = width * tile.ratio
  val shape = RoundedCornerShape(Radius.lg)
  val fill = when (tile) {
    is CollageTile.Loro -> when (tile.tone) {
      TileTone.SUN -> Palette.sun
      TileTone.FOREST -> Palette.forest
      TileTone.LEAF_SOFT -> Palette.greenSoft
      TileTone.SUN_SOFT -> Palette.sunSoft
    }
    CollageTile.Invoice, CollageTile.Estimate -> Palette.surface
    CollageTile.Voice -> Palette.forest
    CollageTile.Sent -> Palette.greenSoft
    CollageTile.Collected -> Palette.sunSoft
  }
  // The white cards need an edge on the near-white page, and the forest tiles one on the dark page.
  val outlined = tile == CollageTile.Invoice || tile == CollageTile.Estimate
  val edge = if (outlined) Palette.line.copy(alpha = 0.9f) else Palette.onForest.copy(alpha = 0.07f)
  Box(modifier.size(width, height).clip(shape).background(fill).border(1.dp, edge, shape)) {
    if (picture != null) {
      // His feet near the bottom edge, his crest inside the top one.
      Image(
        bitmap = picture,
        contentDescription = null,
        modifier = Modifier.align(Alignment.Center).requiredSize(width * 1.04f).offset(y = width * 0.07f),
        contentScale = ContentScale.Fit,
        filterQuality = FilterQuality.High,
      )
    } else {
      val scale = width / DESIGN
      Box(
        Modifier
          .wrapContentSize(Alignment.TopStart, unbounded = true)
          .graphicsLayer {
            scaleX = scale
            scaleY = scale
            transformOrigin = TransformOrigin(0f, 0f)
          }
          .size(DESIGN, DESIGN * tile.ratio),
      ) {
        TileArt(tile, lang)
      }
    }
  }
}

/** The small drawing on a product tile. */
@Composable
private fun TileArt(tile: CollageTile, lang: Lang) {
  val w = Words(lang)
  when (tile) {
    CollageTile.Invoice -> TileDocument(w("Factura", "Invoice"), "F-0012", "Ana Ruiz", "\$1,200", w("Pagada", "Paid"))
    CollageTile.Estimate -> TileDocument(w("Estimado", "Estimate"), "P-0007", "Luis Mora", "\$4,800", w("Aceptado", "Accepted"))
    CollageTile.Voice -> Column(Modifier.fillMaxSize().padding(Space.sm), verticalArrangement = Arrangement.spacedBy(Space.sm)) {
      Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.xs)) {
        Box(Modifier.size(32.dp).background(Palette.sun, CircleShape), contentAlignment = Alignment.Center) {
          LoroGlyph(LoroIcon.Mic, tint = Palette.forest, size = 16.dp)
        }
        Waveform()
      }
      LoroText(w("«Pinté la sala…»", "\"I painted the living room…\""), TypeStyle.Caption, Palette.onForest, maxLines = 2)
    }
    CollageTile.Sent -> Column(Modifier.fillMaxSize().padding(Space.sm), verticalArrangement = Arrangement.spacedBy(Space.xxs, Alignment.CenterVertically)) {
      LoroText(w("Factura F-0012", "Invoice F-0012"), TypeStyle.Caption, Palette.muted, maxLines = 1)
      Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.xxs)) {
        LoroText(w("Enviada", "Sent"), TypeStyle.BodyStrong, Palette.green, maxLines = 1)
        // Two ticks, one behind the other: delivered and seen.
        Box(Modifier.width(22.dp), contentAlignment = Alignment.Center) {
          LoroGlyph(LoroIcon.Check, tint = Palette.green, size = 14.dp, modifier = Modifier.offset(x = (-3).dp))
          LoroGlyph(LoroIcon.Check, tint = Palette.green, size = 14.dp, modifier = Modifier.offset(x = 3.dp))
        }
      }
    }
    CollageTile.Collected -> Column(Modifier.fillMaxSize().padding(Space.sm), verticalArrangement = Arrangement.Center) {
      Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.xxs)) {
        LoroText("\$2,450", TypeStyle.Figure, maxLines = 1)
        // Going up.
        LoroGlyph(LoroIcon.Up, tint = Palette.green, size = 16.dp, modifier = Modifier.graphicsLayer { rotationZ = 45f })
      }
      LoroText(w("cobrado este mes", "collected this month"), TypeStyle.Caption, Palette.muted, maxLines = 1, shrink = true)
    }
    is CollageTile.Loro -> {}
  }
}

/** A small invoice or estimate: what it is, who it's for, two lines of work, the total, its state. */
@Composable
private fun TileDocument(kind: String, number: String, who: String, amount: String, status: String) {
  Column(Modifier.fillMaxSize().padding(Space.sm), verticalArrangement = Arrangement.spacedBy(Space.xs)) {
    Row(horizontalArrangement = Arrangement.spacedBy(Space.xxs)) {
      LoroText(kind, TypeStyle.Caption, Palette.muted, modifier = Modifier.weight(1f), maxLines = 1)
      LoroText(number, TypeStyle.Caption, Palette.muted, maxLines = 1)
    }
    LoroText(who, TypeStyle.BodyStrong, maxLines = 1)
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
      Box(Modifier.size(84.dp, 6.dp).background(Palette.line, RoundedCornerShape(Radius.pill)))
      Box(Modifier.size(56.dp, 6.dp).background(Palette.line, RoundedCornerShape(Radius.pill)))
    }
    Spacer(Modifier.weight(1f))
    LoroText(amount, TypeStyle.Heading, maxLines = 1)
    StatusPill(status, PillTone.Good)
  }
}

/** A voice note's shape: bars of different heights. Still: it is a picture of a recording. */
@Composable
private fun Waveform() {
  val heights = listOf(8, 16, 24, 12, 20, 28, 14, 22, 10, 18)
  Row(Modifier.height(32.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(3.dp)) {
    for (h in heights) {
      Box(Modifier.size(4.dp, h.dp).background(Palette.sun, RoundedCornerShape(Radius.pill)))
    }
  }
}
