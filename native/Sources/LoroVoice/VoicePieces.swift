import Foundation

/// Cuts what Loro will say into pieces he can start saying one at a time, so the first sentence
/// plays while the rest is still being turned into sound. Same rule as the web app (useVoice.ts):
/// 170 characters or fewer is one piece; longer text goes by sentences, where a piece under 25
/// characters joins the next and later pieces merge up to 160.
public enum VoicePieces {
  public static func split(_ text: String) -> [String] {
    let clean = text.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !clean.isEmpty else { return [] }
    // Something short is said in one breath: cut in pieces, each sentence starts cold and it sounds read.
    if clean.count <= 170 { return [clean.split(whereSeparator: \.isWhitespace).joined(separator: " ")] }
    var sentences: [String] = []
    var current = ""
    let chars = Array(clean)
    for (i, ch) in chars.enumerated() {
      current.append(ch)
      let ends = ".!?…".contains(ch)
      let nextIsSpace = i + 1 >= chars.count || chars[i + 1].isWhitespace
      if ends && nextIsSpace {
        let s = current.trimmingCharacters(in: .whitespaces)
        if !s.isEmpty { sentences.append(s) }
        current = ""
      }
    }
    let rest = current.trimmingCharacters(in: .whitespaces)
    if !rest.isEmpty { sentences.append(rest) }

    var pieces: [String] = []
    var hold = ""
    for s in sentences {
      let joined = hold.isEmpty ? s : hold + " " + s
      if pieces.isEmpty {
        // The first piece is as short as it can be while still sounding like a sentence.
        if joined.count < 25 { hold = joined } else { pieces.append(joined); hold = "" }
      } else if joined.count <= 160 {
        hold = joined
      } else {
        if !hold.isEmpty { pieces.append(hold) }
        hold = s
      }
    }
    if !hold.isEmpty { pieces.append(hold) }
    return pieces
  }
}
