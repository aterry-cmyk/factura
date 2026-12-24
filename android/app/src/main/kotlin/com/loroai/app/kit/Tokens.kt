package com.loroai.app.kit

import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

// Loro's design tokens. Every colour, size, space, corner and timing in the app comes from here:
// change a value once and every screen follows. The values are the iPhone app's
// (native/Sources/LoroKit/Design/Tokens.swift), which match the web app's palette.

/** The colours that change between light and dark mode. */
@Immutable
data class LoroColors(
  val dark: Boolean,
  val page: Color,
  val surface: Color,
  val surfaceSoft: Color,
  val ink: Color,
  val muted: Color,
  val line: Color,
  val sunSoft: Color,
  val green: Color,
  val greenSoft: Color,
  val warn: Color,
  val warnSoft: Color,
  val bad: Color,
  val badSoft: Color,
)

val LightLoroColors = LoroColors(
  dark = false,
  page = Color(0xFFF5F8F3),
  surface = Color(0xFFFFFFFF),
  surfaceSoft = Color(0xFFEEF1EA),
  ink = Color(0xFF14261D),
  muted = Color(0xFF56685E),
  line = Color(0xFFDFE7E0),
  sunSoft = Color(0xFFFFF3D6),
  green = Color(0xFF087A14),
  greenSoft = Color(0xFFE6F5E4),
  warn = Color(0xFF8A5300),
  warnSoft = Color(0xFFFFF1D6),
  bad = Color(0xFFB3261E),
  badSoft = Color(0xFFFDECEA),
)

val DarkLoroColors = LoroColors(
  dark = true,
  page = Color(0xFF0E1712),
  surface = Color(0xFF15221B),
  surfaceSoft = Color(0xFF1D2E25),
  ink = Color(0xFFEAF2EC),
  muted = Color(0xFF9DB0A4),
  line = Color(0xFF26372D),
  sunSoft = Color(0xFF3A2C0C),
  green = Color(0xFF45D65A),
  greenSoft = Color(0xFF163221),
  warn = Color(0xFFF0B45A),
  warnSoft = Color(0xFF33270F),
  bad = Color(0xFFFF8A80),
  badSoft = Color(0xFF3A1A18),
)

val LocalLoroColors = staticCompositionLocalOf { LightLoroColors }

/** The palette: warm ivory page, forest-green ink, golden-yellow actions. Use nothing else. */
object Palette {
  /** The page: a warm off-white with a breath of green. */
  val page: Color @Composable @ReadOnlyComposable get() = LocalLoroColors.current.page
  /** Cards and fields. */
  val surface: Color @Composable @ReadOnlyComposable get() = LocalLoroColors.current.surface
  /** A quieter surface, for grouped rows and the bottom bar. */
  val surfaceSoft: Color @Composable @ReadOnlyComposable get() = LocalLoroColors.current.surfaceSoft
  /** Text and dark fills: deep forest green (near-white in dark mode). */
  val ink: Color @Composable @ReadOnlyComposable get() = LocalLoroColors.current.ink
  /** Supporting text. */
  val muted: Color @Composable @ReadOnlyComposable get() = LocalLoroColors.current.muted
  /** Hairlines. */
  val line: Color @Composable @ReadOnlyComposable get() = LocalLoroColors.current.line
  val sunSoft: Color @Composable @ReadOnlyComposable get() = LocalLoroColors.current.sunSoft
  /** "Good": paid, accepted, links. */
  val green: Color @Composable @ReadOnlyComposable get() = LocalLoroColors.current.green
  val greenSoft: Color @Composable @ReadOnlyComposable get() = LocalLoroColors.current.greenSoft
  val warn: Color @Composable @ReadOnlyComposable get() = LocalLoroColors.current.warn
  val warnSoft: Color @Composable @ReadOnlyComposable get() = LocalLoroColors.current.warnSoft
  val bad: Color @Composable @ReadOnlyComposable get() = LocalLoroColors.current.bad
  val badSoft: Color @Composable @ReadOnlyComposable get() = LocalLoroColors.current.badSoft
  /** True in dark mode. */
  val isDark: Boolean @Composable @ReadOnlyComposable get() = LocalLoroColors.current.dark

  // The same in both modes.
  /** Always the deep forest green (text on yellow, dark cards). */
  val forest = Color(0xFF14261D)
  val forestSoft = Color(0xFF1D2E25)
  /** Loro's golden yellow: the main action. */
  val sun = Color(0xFFFFB81A)
  /** The pressed edge under a yellow button. */
  val sunDeep = Color(0xFFF29D00)
  /** Loro's feathers and crest, for small accents only. */
  val leaf = Color(0xFF00D30F)
  val crest = Color(0xFFED3224)
  /** The blue of the sky tile on the sign-in collage. */
  val sky = Color(0xFF8ED1F5)
  /** Text on a dark (forest) surface. */
  val onForest = Color(0xFFF5F8F3)
  val onForestMuted = Color(0xFF9DB0A4)
}

/** The spacing scale. Nothing in the app uses a space that isn't here. */
object Space {
  val xxs = 4.dp
  val xs = 8.dp
  val sm = 12.dp
  val md = 16.dp
  val lg = 20.dp
  val xl = 24.dp
  val xxl = 32.dp
  val xxxl = 44.dp
  /** Left and right edge of every screen. */
  val screen = 20.dp
  /** Inside a card. */
  val card = 16.dp
}

/** Corner radii. */
object Radius {
  val sm = 10.dp
  val md = 14.dp
  val lg = 20.dp
  val xl = 28.dp
  val pill = 999.dp
}

/** Fixed control sizes. (Android's own minimum touch target is 48dp, so `tap` is 48 here, 44 on iPhone.) */
object Sizes {
  /** The smallest thing a finger can hit. */
  val tap = 48.dp
  val buttonLarge = 54.dp
  val button = 46.dp
  val buttonCompact = 36.dp
  val field = 52.dp
  val icon = 22.dp
  /** Widest a column of content gets (tablets, landscape). */
  val column = 520.dp
}

/** Depth: how much a surface floats. */
@Immutable
data class Elevation(val color: Color, val radius: Dp) {
  companion object {
    /** Resting cards. */
    val card = Elevation(Color(0xFF14261D).copy(alpha = 0.10f), 5.dp)
    /** Things that float: the input bar, sheets. */
    val float = Elevation(Color(0xFF14261D).copy(alpha = 0.18f), 12.dp)
    /** The yellow glow under the main voice button. */
    val sun = Elevation(Color(0xFFF29D00).copy(alpha = 0.55f), 12.dp)
  }
}

/** A soft shadow under a shape. Put it before `background`. */
fun Modifier.elevation(e: Elevation, shape: Shape): Modifier =
  shadow(elevation = e.radius, shape = shape, clip = false, ambientColor = e.color, spotColor = e.color)
