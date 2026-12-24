package com.loroai.app.kit

import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.text.TextAutoSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.sp
import com.loroai.app.R

// Loro's type: Baloo 2 for headings (round, friendly), DM Sans for everything you read.
// Eight styles, no others. Sizes are in sp, so each follows the phone's text-size setting.

val Baloo = FontFamily(
  Font(R.font.baloo2_bold, FontWeight.Bold),
  Font(R.font.baloo2_extrabold, FontWeight.ExtraBold),
)

val DmSans = FontFamily(
  Font(R.font.dmsans_regular, FontWeight.Normal),
  Font(R.font.dmsans_medium, FontWeight.Medium),
  Font(R.font.dmsans_semibold, FontWeight.SemiBold),
  Font(R.font.dmsans_bold, FontWeight.Bold),
)

enum class TypeStyle(val size: Int, private val heading: Boolean, val weight: FontWeight, private val line: Int, private val tracking: Float) {
  /** The one big line on a screen: "¿Qué hacemos hoy?" */
  Display(32, true, FontWeight.ExtraBold, 40, -0.3f),
  /** A screen's title or a question in a wizard. */
  Title(26, true, FontWeight.Bold, 33, -0.3f),
  /** A section or card heading. */
  Heading(20, true, FontWeight.Bold, 26, 0f),
  /** Big numbers: money totals. */
  Figure(28, true, FontWeight.Bold, 35, 0f),
  /** Emphasised body: row titles, button labels. */
  BodyStrong(17, false, FontWeight.SemiBold, 25, 0f),
  /** What you read. */
  Body(17, false, FontWeight.Normal, 25, 0f),
  /** Supporting lines under a title. */
  Support(15, false, FontWeight.Normal, 21, 0f),
  /** Labels, chips, timestamps. */
  Caption(13, false, FontWeight.Medium, 18, 0f);

  val family: FontFamily get() = if (heading) Baloo else DmSans

  val textStyle: TextStyle
    get() = TextStyle(
      fontFamily = family,
      fontWeight = weight,
      fontSize = size.sp,
      lineHeight = line.sp,
      letterSpacing = tracking.sp,
    )
}

/**
 * Words on screen, in one of Loro's eight styles. This is the only way text is drawn.
 * [shrink] keeps a one-liner on one line by making it a little smaller before cutting it
 * (long names, big amounts).
 */
@Composable
fun LoroText(
  text: String,
  style: TypeStyle = TypeStyle.Body,
  color: Color = Palette.ink,
  modifier: Modifier = Modifier,
  maxLines: Int = Int.MAX_VALUE,
  align: TextAlign = TextAlign.Start,
  weight: FontWeight? = null,
  shrink: Boolean = false,
  size: TextUnit = TextUnit.Unspecified,
) {
  var ts = style.textStyle.copy(color = color, textAlign = align)
  if (weight != null) ts = ts.copy(fontWeight = weight)
  if (size != TextUnit.Unspecified) ts = ts.copy(fontSize = size, lineHeight = TextUnit.Unspecified)
  if (shrink) {
    val top = ts.fontSize
    BasicText(
      text = text,
      modifier = modifier,
      style = ts.copy(lineHeight = TextUnit.Unspecified),
      overflow = TextOverflow.Ellipsis,
      maxLines = if (maxLines == Int.MAX_VALUE) 1 else maxLines,
      autoSize = TextAutoSize.StepBased(minFontSize = (top.value * 0.7f).sp, maxFontSize = top, stepSize = 1.sp),
    )
  } else {
    BasicText(
      text = text,
      modifier = modifier,
      style = ts,
      overflow = TextOverflow.Ellipsis,
      maxLines = maxLines,
    )
  }
}
