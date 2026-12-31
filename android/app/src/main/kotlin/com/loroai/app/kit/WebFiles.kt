package com.loroai.app.kit

// What a web page is asking for when it opens a file chooser, worked out without Android so it can
// be checked: the camera (the estimator's "Tomar una foto") or the gallery.

object WebFiles {
  /**
   * True when the page asked for a new photo from the camera: its input has `capture` and takes
   * pictures (it accepts images, or names no type at all).
   */
  fun camera(capture: Boolean, accept: List<String>): Boolean {
    if (!capture) return false
    val types = accept.map { it.trim().lowercase() }.filter { it.isNotEmpty() }
    return types.isEmpty() || types.any { it.startsWith("image/") || it == "*/*" || isPictureEnding(it) }
  }

  /** The kind of file the gallery picker shows: the page's first type, or everything. */
  fun pickerType(accept: List<String>): String {
    val type = accept.firstOrNull { it.isNotBlank() }?.trim() ?: return "*/*"
    return if (type.contains("/")) type else "*/*"
  }

  /** The name of a photo taken for a page, and whether a file in the shared folder is one. */
  fun photoName(now: Long): String = "$PHOTO_PREFIX$now.jpg"
  fun isPhoto(name: String): Boolean = name.startsWith(PHOTO_PREFIX) && name.endsWith(".jpg")

  /** A photo taken for a page is only needed until the page has read it: a day is plenty. */
  fun stale(name: String, modified: Long, now: Long): Boolean = isPhoto(name) && now - modified > KEEP_MS

  private fun isPictureEnding(type: String): Boolean = type in setOf(".jpg", ".jpeg", ".png", ".heic", ".webp")

  private const val PHOTO_PREFIX = "foto-"
  private const val KEEP_MS = 24L * 60 * 60 * 1000
}
