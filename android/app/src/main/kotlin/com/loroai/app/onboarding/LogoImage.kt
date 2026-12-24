package com.loroai.app.onboarding

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.media.ExifInterface
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import kotlin.math.max

// Photos on a phone are usually several megabytes (and sometimes HEIC or WebP), and the server
// takes only a PNG or JPEG up to 1 MB. Rather than refuse them, the picture is made smaller and
// saved again as PNG (when it has see-through parts) or JPEG. This is the one file of the setup
// that needs Android itself, so it is kept apart from the rules (`LogoFile`).

object LogoImage {
  /**
   * A file the server will take: the picture as it is when it already fits the rules, otherwise a
   * smaller copy. Refused when it isn't a picture at all, or can't be made small enough.
   * Slow for a big photo: call it off the main thread.
   */
  fun prepare(data: ByteArray): LogoResult {
    val asIs = LogoFile.check(data)
    if (asIs is LogoResult.Ready) return asIs
    for (side in intArrayOf(1024, 640, 320)) {
      val picture = decode(data, side) ?: return LogoResult.Refused(LogoFile.Problem.BAD_TYPE)
      val clear = picture.hasAlpha()
      val out = ByteArrayOutputStream()
      val written = picture.compress(if (clear) Bitmap.CompressFormat.PNG else Bitmap.CompressFormat.JPEG, 86, out)
      picture.recycle()
      if (!written) return LogoResult.Refused(LogoFile.Problem.BAD_TYPE)
      val bytes = out.toByteArray()
      if (bytes.size <= LogoFile.MAX_BYTES) return LogoResult.Ready(bytes, if (clear) "image/png" else "image/jpeg")
    }
    return LogoResult.Refused(LogoFile.Problem.TOO_BIG)
  }

  /** The picture to show on screen, from a file's bytes; null when it can't be read. */
  fun preview(data: ByteArray): Bitmap? = decode(data, 600)

  /** The picture with its longest side at most `side` pixels, turned the way the camera held it. */
  private fun decode(data: ByteArray, side: Int): Bitmap? {
    try {
      val bounds = BitmapFactory.Options()
      bounds.inJustDecodeBounds = true
      BitmapFactory.decodeByteArray(data, 0, data.size, bounds)
      if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
      // Read it at a half, a quarter… while that is still at least the size wanted.
      var sample = 1
      while (max(bounds.outWidth, bounds.outHeight) / (sample * 2) >= side) sample *= 2
      val options = BitmapFactory.Options()
      options.inSampleSize = sample
      val raw = BitmapFactory.decodeByteArray(data, 0, data.size, options) ?: return null
      val longest = max(raw.width, raw.height)
      val scale = if (longest > side) side.toFloat() / longest else 1f
      val turn = rotation(data)
      if (scale == 1f && turn == 0) return raw
      val matrix = Matrix()
      matrix.postScale(scale, scale)
      if (turn != 0) matrix.postRotate(turn.toFloat())
      val made = Bitmap.createBitmap(raw, 0, 0, raw.width, raw.height, matrix, true)
      if (made !== raw) raw.recycle()
      return made
    } catch (_: Exception) {
      return null
    } catch (_: OutOfMemoryError) {
      return null
    }
  }

  /** Degrees to turn a photo so it stands upright (a camera stores which way it was held). */
  private fun rotation(data: ByteArray): Int = try {
    when (ExifInterface(ByteArrayInputStream(data)).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
      ExifInterface.ORIENTATION_ROTATE_90 -> 90
      ExifInterface.ORIENTATION_ROTATE_180 -> 180
      ExifInterface.ORIENTATION_ROTATE_270 -> 270
      else -> 0
    }
  } catch (_: Exception) {
    0
  }
}
