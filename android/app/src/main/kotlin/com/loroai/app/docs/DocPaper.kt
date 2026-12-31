package com.loroai.app.docs

import android.graphics.BitmapFactory
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.loroai.app.data.*
import com.loroai.app.kit.*

// The invoice or estimate as a sheet of paper, in the look of the PDF template (lib/pdf.ts):
// title and number, the logo or the business's initials, De / Para, the ink-green card with the
// amount and the dates, the lines, the sums ending in the ink-green band, how to pay, the terms,
// the notes and the thank-you. Worded in the document's own language. What each piece says is in
// `PaperLogic`; this file only draws.

/** The paper's own colours. Paper stays light in dark mode, so none of these follow the theme. */
internal object Paper {
  val sheet = Color(0xFFFFFFFF)
  val ink = Color(0xFF1A1F24)
  val muted = Color(0xFF667085)
  val rule = Color(0xFFE3E7EC)
  val soft = Color(0xFFF3F5F7)

  /** Loro's ink green: the one colour on the sheet. */
  val accent = Color(0xFF14261D)
  val onAccent = Color(0xFFFFFFFF)
  val onAccentSoft = Color(0xFFB9C9BF)
  val accentRule = Color(0xFF3A5145)
  val good = Color(0xFF087A14)
  val goodSoft = Color(0xFFE6F5E4)
  val bad = Color(0xFFB3261E)
  val badSoft = Color(0xFFFDECEA)
}

/** The business's logo from the bytes the server keeps, made small enough to draw; null when it can't be read. */
internal fun decodeLogo(bytes: ByteArray): ImageBitmap? = try {
  val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
  BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
  var sample = 1
  while (maxOf(bounds.outWidth, bounds.outHeight) / sample > 1024) sample *= 2
  BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sample })?.asImageBitmap()
} catch (_: Exception) {
  // A logo that can't be read is left off: the initials stand in.
  null
}

/**
 * @param logo the business's logo; without one the sheet shows the business's initials on a tile.
 * @param onAddress tapping the job's address (it opens in Maps); null leaves it as plain words.
 */
@Composable
internal fun DocPaper(detail: DocDetail, modifier: Modifier = Modifier, logo: ImageBitmap? = null, onAddress: (() -> Unit)? = null) {
  val doc = detail.doc
  val lang = doc.lang
  val w = Words(lang)
  val shape = RoundedCornerShape(Radius.lg)
  val due = PaperLogic.dueCents(detail)
  val business = if (doc.business.name.isEmpty()) w("Tu negocio", "Your business") else doc.business.name

  BoxWithConstraints(
    modifier
      .fillMaxWidth()
      .elevation(Elevation.card, shape)
      .background(Paper.sheet, shape)
      .border(1.dp, Paper.rule, shape)
      .padding(Space.card),
  ) {
    // A narrow phone stacks what a wider one sets side by side, so nothing is squeezed or cut.
    val narrow = maxWidth < 300.dp
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Space.md)) {
      // The title, the number, and the business's mark
      Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(Space.sm)) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
          LoroText(PaperLogic.title(doc.kind, w), TypeStyle.Display, Paper.ink, modifier = Modifier.semantics { heading() }, maxLines = 1, shrink = true)
          Flow(modifier = Modifier.fillMaxWidth(), spacing = Space.xs, lineSpacing = Space.xxs) {
            LoroText(PaperLogic.numberLine(doc.number, w), TypeStyle.Support, Paper.muted, maxLines = 1)
            val tag = PaperLogic.tag(doc.status, w)
            if (tag != null) PaperTag(tag)
          }
        }
        Mark(logo, PaperLogic.monogram(doc.business.name))
      }
      PaperRule()

      // Who it is from, and who it is for
      if (narrow) {
        Column(verticalArrangement = Arrangement.spacedBy(Space.md)) {
          Party(PaperLogic.fromLabel(w), business, PaperLogic.fromLines(doc.business).map { PaperLogic.PartyLine(it) })
          BillTo(doc, w, onAddress)
        }
      } else {
        Row(horizontalArrangement = Arrangement.spacedBy(Space.md)) {
          Party(PaperLogic.fromLabel(w), business, PaperLogic.fromLines(doc.business).map { PaperLogic.PartyLine(it) }, Modifier.weight(1f))
          BillTo(doc, w, onAddress, Modifier.weight(1f))
        }
      }

      // The amount and the dates, on Loro's ink green
      Column(
        modifier = Modifier
          .fillMaxWidth()
          .background(Paper.accent, RoundedCornerShape(Radius.md))
          .padding(horizontal = Space.md, vertical = Space.sm)
          .semantics(mergeDescendants = true) {},
        verticalArrangement = Arrangement.spacedBy(Space.xxs),
      ) {
        SmallLabel(PaperLogic.cardLabel(doc.kind, doc.status, w), Paper.onAccentSoft)
        LoroText(Money.format(due, lang), TypeStyle.Figure, Paper.onAccent, maxLines = 1, shrink = true)
        PaperRule(Modifier.padding(vertical = Space.xxs), Paper.accentRule)
        for ((label, value) in PaperLogic.dateRows(doc, w)) {
          Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.sm)) {
            LoroText(label, TypeStyle.Caption, Paper.onAccentSoft, modifier = Modifier.weight(1f), maxLines = 1)
            LoroText(value, TypeStyle.Caption, Paper.onAccent, maxLines = 1, weight = FontWeight.Bold)
          }
        }
      }

      // The lines
      Column(Modifier.fillMaxWidth()) {
        Row(
          modifier = Modifier.fillMaxWidth().background(Paper.soft, RoundedCornerShape(Radius.sm)).padding(horizontal = Space.sm, vertical = Space.xs),
          verticalAlignment = Alignment.CenterVertically,
          horizontalArrangement = Arrangement.spacedBy(Space.sm),
        ) {
          SmallLabel(PaperLogic.descriptionLabel(w), Paper.muted, Modifier.weight(1f))
          SmallLabel(PaperLogic.amountLabel(w), Paper.muted)
        }
        for (item in doc.items) {
          val about = item.detail
          val hasDetail = about != null && about.isNotEmpty()
          val quantity = DocsLogic.quantityLine(item.quantity, item.unitPriceCents, lang)
          val amount = Money.format(item.totalCents, lang)
          Column(Modifier.fillMaxWidth().padding(horizontal = Space.sm, vertical = Space.sm), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            if (narrow) {
              // The description gets the whole width; the sum sits under it, beside how it was worked out.
              LoroText(item.description, if (hasDetail) TypeStyle.BodyStrong else TypeStyle.Body, Paper.ink)
              if (about != null && hasDetail) LoroText(about, TypeStyle.Caption, Paper.muted)
              Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.sm)) {
                LoroText(quantity, TypeStyle.Caption, Paper.muted, modifier = Modifier.weight(1f), maxLines = 1, shrink = true)
                LoroText(amount, TypeStyle.BodyStrong, Paper.ink, maxLines = 1)
              }
            } else {
              Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(Space.sm)) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                  LoroText(item.description, if (hasDetail) TypeStyle.BodyStrong else TypeStyle.Body, Paper.ink)
                  if (about != null && hasDetail) LoroText(about, TypeStyle.Caption, Paper.muted)
                  LoroText(quantity, TypeStyle.Caption, Paper.muted, maxLines = 1, shrink = true)
                }
                LoroText(amount, TypeStyle.BodyStrong, Paper.ink, maxLines = 1)
              }
            }
          }
          PaperRule()
        }
      }

      // The sums, ending in the band
      Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Space.xs)) {
        for (row in PaperLogic.sumRows(detail, w)) {
          Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = Space.sm),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(Space.sm),
          ) {
            LoroText(
              row.label, TypeStyle.Support, if (row.strong) Paper.ink else Paper.muted,
              modifier = Modifier.weight(1f), weight = if (row.strong) FontWeight.Bold else null,
            )
            LoroText(Money.format(row.cents, lang), TypeStyle.Support, Paper.ink, maxLines = 1, weight = if (row.strong) FontWeight.Bold else null)
          }
        }
        // A long amount on a narrow phone goes under its words rather than shrinking.
        SplitRow(
          Modifier
            .fillMaxWidth()
            .background(Paper.accent, RoundedCornerShape(Radius.sm))
            .padding(horizontal = Space.sm, vertical = Space.sm)
            .semantics(mergeDescendants = true) {},
        ) {
          LoroText(PaperLogic.bandLabel(doc.kind, doc.status, w), TypeStyle.BodyStrong, Paper.onAccent, maxLines = 1)
          LoroText(Money.format(due, lang), TypeStyle.Heading, Paper.onAccent, maxLines = 1)
        }
      }

      // How to pay, the late-charge terms, the notes
      for (section in PaperLogic.sections(doc, w)) {
        Column(verticalArrangement = Arrangement.spacedBy(Space.xxs)) {
          SmallLabel(section.label, Paper.muted)
          for (line in section.lines) LoroText(line, TypeStyle.Support, Paper.ink)
        }
      }

      LoroText(PaperLogic.thankYou(w), TypeStyle.BodyStrong, Paper.accent)
    }
  }
}

/** A small label in capitals: "DE", "TOTAL A PAGAR", "CÓMO PAGAR". */
@Composable
private fun SmallLabel(text: String, color: Color, modifier: Modifier = Modifier) {
  LoroText(text, TypeStyle.Caption, color, modifier = modifier, maxLines = 1, weight = FontWeight.Bold, shrink = true, size = 11.sp)
}

/** A hairline on the paper. */
@Composable
private fun PaperRule(modifier: Modifier = Modifier, color: Color = Paper.rule) {
  Box(modifier.fillMaxWidth().height(1.dp).background(color))
}

/** "PAGADA" in green or "ANULADA" in red, beside the number. */
@Composable
private fun PaperTag(tag: PaperLogic.Tag) {
  val good = tag.tone == PaperLogic.TagTone.GOOD
  Box(Modifier.background(if (good) Paper.goodSoft else Paper.badSoft, RoundedCornerShape(Radius.pill)).padding(horizontal = Space.xs, vertical = 2.dp)) {
    LoroText(tag.text, TypeStyle.Caption, if (good) Paper.good else Paper.bad, maxLines = 1, weight = FontWeight.Bold, size = 11.sp)
  }
}

/** The business's logo, or its initials on an ink-green tile so the sheet still has a mark. */
@Composable
private fun Mark(logo: ImageBitmap?, letters: String) {
  val side: Dp = 56.dp
  if (logo != null && logo.width > 0 && logo.height > 0) {
    // As tall as the tile, and never wider than twice that: a wide logo gets shorter instead.
    val ratio = logo.width.toFloat() / logo.height.toFloat()
    val height = minOf(side.value, 112f / ratio)
    Image(
      bitmap = logo, contentDescription = null,
      modifier = Modifier.size(width = (height * ratio).dp, height = height.dp),
      contentScale = ContentScale.Fit,
    )
  } else if (letters.isNotEmpty()) {
    Box(Modifier.size(side).background(Paper.accent, RoundedCornerShape(12.dp)).clearAndSetSemantics {}, contentAlignment = Alignment.Center) {
      LoroText(letters, TypeStyle.Heading, Paper.onAccent, maxLines = 1, shrink = true)
    }
  }
}

/** "PARA" with the client, and under it where the work is done when the document says. */
@Composable
private fun BillTo(doc: Doc, w: Words, onAddress: (() -> Unit)?, modifier: Modifier = Modifier) {
  val address = PaperLogic.jobAddress(doc)
  Column(modifier, verticalArrangement = Arrangement.spacedBy(Space.xs)) {
    Party(PaperLogic.toLabel(w), doc.customer.name, PaperLogic.toLines(doc.customer))
    if (address.isNotEmpty()) {
      val tap = if (onAddress == null) {
        Modifier
      } else {
        Modifier.clickable(onClickLabel = PaperLogic.openMap(w), role = Role.Button, onClick = onAddress)
      }
      Column(tap.semantics(mergeDescendants = true) {}, verticalArrangement = Arrangement.spacedBy(2.dp)) {
        SmallLabel(PaperLogic.jobAddressLabel(w).uppercase(), Paper.muted)
        LoroText(address, TypeStyle.Caption, Paper.ink)
      }
    }
  }
}

/** "DE" or "PARA", the name in bold, and the quiet lines under it. */
@Composable
private fun Party(label: String, name: String, lines: List<PaperLogic.PartyLine>, modifier: Modifier = Modifier) {
  Column(modifier.semantics(mergeDescendants = true) {}, verticalArrangement = Arrangement.spacedBy(2.dp)) {
    SmallLabel(label.uppercase(), Paper.muted)
    LoroText(name, TypeStyle.BodyStrong, Paper.ink)
    for (line in lines) LoroText(PaperLogic.commaBreaks(line.text), TypeStyle.Caption, if (line.ink) Paper.ink else Paper.muted)
  }
}
