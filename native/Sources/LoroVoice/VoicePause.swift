import Foundation
import LoroKit

// How long Loro waits, after the last word, before taking it that the person finished.
// People stop to think in the middle of a job ("pinté la cocina… y también el pasillo"): at 1.6
// seconds Loro kept jumping in on them. The wait now follows what has been heard so far.
// A plain rule with no microphone, so it can be checked (`swift run LoroChecks`).

public enum VoicePause {
  /// The thought looks unfinished: a few words only, or it ends on a word that asks for more.
  public static let unfinished: Double = 3.6
  /// Anything else.
  public static let finished: Double = 2.4
  /// Fewer words than this is still the start of a thought.
  public static let fewWords = 4

  /// Words that a sentence about a job doesn't end on, in Spanish and in English.
  static let openEs: Set<String> = [
    "y", "e", "o", "u", "ni", "de", "del", "la", "el", "los", "las", "un", "una", "unos", "unas", "para", "por", "con", "en", "a", "al", "que",
    "más", "mas", "también", "tambien", "pero", "como", "son", "es", "cuesta", "cuestan", "vale", "cobré", "cobre", "total", "precio",
  ]
  static let openEn: Set<String> = [
    "and", "or", "the", "a", "an", "for", "to", "of", "with", "in", "at", "plus", "also", "but", "is", "was", "costs", "cost", "price", "total", "by",
  ]

  /// The words heard so far, lower-cased, with punctuation taken off; what is only punctuation is left out.
  public static func words(_ heard: String) -> [String] {
    heard.split(whereSeparator: \.isWhitespace).compactMap { piece in
      let word = String(piece.lowercased().unicodeScalars.filter { CharacterSet.alphanumerics.contains($0) })
      return word.isEmpty ? nil : word
    }
  }

  /// True when what was heard looks like it has more coming.
  public static func looksUnfinished(_ heard: String, lang: Lang) -> Bool {
    let said = words(heard)
    guard said.count >= fewWords, let last = said.last else { return true }
    // Both lists whatever the language he is listening in: people mix Spanish and English mid-sentence.
    _ = lang
    return openEs.contains(last) || openEn.contains(last)
  }

  /// Seconds of quiet after the last word that end the turn: 3.6 while the thought looks
  /// unfinished, 2.4 otherwise. (Waiting for a first word is its own, longer wait.)
  public static func after(_ heard: String, lang: Lang) -> Double {
    looksUnfinished(heard, lang: lang) ? unfinished : finished
  }
}
