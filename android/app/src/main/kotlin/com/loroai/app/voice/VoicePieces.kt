package com.loroai.app.voice

/**
 * Cuts what Loro will say into pieces he can start saying one at a time, so the first sentence
 * plays while the rest is still being turned into sound. Same rule as the iPhone app
 * (VoicePieces.swift) and the web app (useVoice.ts): sentences; a piece under 25 characters joins
 * the next; later pieces merge up to 160. Anything of 170 characters or fewer is not cut at all:
 * one breath.
 */
object VoicePieces {
  /** The first piece is at least this long, so it still sounds like a sentence. */
  const val FIRST_MIN = 25
  /** Later pieces are merged up to this many characters. */
  const val LATER_MAX = 160

  /** A reply this short is fetched and said as ONE piece: cut up, each sentence starts cold and sounds read. */
  const val ONE_BREATH = 170

  private val whiteSpace = Regex("\\s+")

  fun split(text: String): List<String> {
    val clean = text.trim()
    if (clean.isEmpty()) return emptyList()
    if (clean.length <= ONE_BREATH) return listOf(clean.replace(whiteSpace, " "))

    val sentences = mutableListOf<String>()
    val current = StringBuilder()
    for (i in clean.indices) {
      val ch = clean[i]
      current.append(ch)
      val ends = ch == '.' || ch == '!' || ch == '?' || ch == '…'
      // "$1,350.50" has a point with a digit after it: that is not the end of a sentence.
      val nextIsSpace = i + 1 >= clean.length || clean[i + 1].isWhitespace()
      if (ends && nextIsSpace) {
        val s = current.toString().trim()
        if (s.isNotEmpty()) sentences.add(s)
        current.setLength(0)
      }
    }
    val rest = current.toString().trim()
    if (rest.isNotEmpty()) sentences.add(rest)

    val pieces = mutableListOf<String>()
    var hold = ""
    for (s in sentences) {
      val joined = if (hold.isEmpty()) s else "$hold $s"
      if (pieces.isEmpty()) {
        // The first piece is as short as it can be while still sounding like a sentence.
        if (joined.length < FIRST_MIN) {
          hold = joined
        } else {
          pieces.add(joined)
          hold = ""
        }
      } else if (joined.length <= LATER_MAX) {
        hold = joined
      } else {
        if (hold.isNotEmpty()) pieces.add(hold)
        hold = s
      }
    }
    if (hold.isNotEmpty()) pieces.add(hold)
    return pieces
  }
}
