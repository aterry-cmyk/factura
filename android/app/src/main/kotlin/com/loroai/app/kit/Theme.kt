package com.loroai.app.kit

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.text.selection.LocalTextSelectionColors
import androidx.compose.foundation.text.selection.TextSelectionColors
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider

/**
 * Wraps the whole app. Screens never read Material's colours or type: they use [Palette],
 * [LoroText] and Loro's own components. Material is only here for the few system pieces
 * (dialogs, the date picker, progress rings) so they come out in Loro's colours too.
 */
@Composable
fun LoroTheme(dark: Boolean = isSystemInDarkTheme(), reduceMotion: Boolean = systemReduceMotion(), content: @Composable () -> Unit) {
  val c = if (dark) DarkLoroColors else LightLoroColors
  val scheme = if (dark) {
    darkColorScheme(
      primary = Palette.sun, onPrimary = Palette.forest, secondary = c.green, onSecondary = c.page,
      background = c.page, onBackground = c.ink, surface = c.surface, onSurface = c.ink,
      surfaceVariant = c.surfaceSoft, onSurfaceVariant = c.muted, outline = c.line, outlineVariant = c.line,
      error = c.bad, onError = c.page, surfaceContainer = c.surface, surfaceContainerHigh = c.surface,
      surfaceContainerHighest = c.surfaceSoft, surfaceContainerLow = c.surface, surfaceContainerLowest = c.page,
      primaryContainer = c.sunSoft, onPrimaryContainer = c.ink, secondaryContainer = c.greenSoft, onSecondaryContainer = c.ink,
    )
  } else {
    lightColorScheme(
      primary = Palette.sun, onPrimary = Palette.forest, secondary = c.green, onSecondary = c.page,
      background = c.page, onBackground = c.ink, surface = c.surface, onSurface = c.ink,
      surfaceVariant = c.surfaceSoft, onSurfaceVariant = c.muted, outline = c.line, outlineVariant = c.line,
      error = c.bad, onError = c.page, surfaceContainer = c.surface, surfaceContainerHigh = c.surface,
      surfaceContainerHighest = c.surfaceSoft, surfaceContainerLow = c.surface, surfaceContainerLowest = c.page,
      primaryContainer = c.sunSoft, onPrimaryContainer = c.ink, secondaryContainer = c.greenSoft, onSecondaryContainer = c.ink,
    )
  }
  CompositionLocalProvider(
    LocalLoroColors provides c,
    LocalReduceMotion provides reduceMotion,
    LocalTextSelectionColors provides TextSelectionColors(handleColor = c.green, backgroundColor = c.green.copy(alpha = 0.25f)),
  ) {
    MaterialTheme(colorScheme = scheme, content = content)
  }
}
