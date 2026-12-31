import Foundation
import LoroKit

// Where the work is done: one optional line on the document. He says it, types it, or takes the
// client's own saved address in one tap. It never stops a save. (The server keeps the same rules:
// lib/validate.ts `cleanAddress`.)

public extension CreateRules {
  /// How long a job address can be.
  static let maxAddressChars = 300

  /// An address as one clean line, the way the server keeps it: line breaks and control characters
  /// become spaces, runs of spaces collapse, the ends are trimmed, and it is cut at 300.
  static func cleanAddress(_ text: String) -> String {
    let flat = String(String.UnicodeScalarView(text.unicodeScalars.map { s -> Unicode.Scalar in
      (s.value <= 0x1f || (0x7f...0x9f).contains(s.value) || s.value == 0x2028 || s.value == 0x2029) ? " " : s
    }))
    let line = flat.split(whereSeparator: \.isWhitespace).joined(separator: " ")
    return trimmed(cut(line))
  }

  /// What the field keeps while he types: still one line, never more than 300. The spaces he is
  /// in the middle of typing stay; `cleanAddress` tidies them when the document is sent.
  static func typedAddress(_ text: String) -> String {
    cut(text.replacingOccurrences(of: "\r\n", with: " ").replacingOccurrences(of: "\n", with: " ").replacingOccurrences(of: "\r", with: " "))
  }

  /// The first 300 (counted the server's way), without cutting a character in two.
  private static func cut(_ text: String) -> String {
    guard text.utf16.count > maxAddressChars else { return text }
    var out = ""
    var used = 0
    for ch in text {
      let n = ch.utf16.count
      if used + n > maxAddressChars { break }
      out.append(ch)
      used += n
    }
    return out
  }

  /// A saved client's own address, offered as the job's address.
  struct ClientAddress: Equatable, Hashable, Sendable {
    public var name: String
    public var address: String
    public init(name: String, address: String) { self.name = name; self.address = address }
  }

  /// The saved client with exactly this name (capitals aside) who has an address of their own.
  static func clientAddress(named name: String, among found: [Customer]) -> ClientAddress? {
    let wanted = trimmed(name).lowercased()
    guard wanted.count >= 2 else { return nil }
    for c in found where trimmed(c.name).lowercased() == wanted {
      let address = cleanAddress(c.address ?? "")
      if !address.isEmpty { return ClientAddress(name: trimmed(c.name), address: address) }
    }
    return nil
  }

  /// The one-tap offer: only while the job's address is empty, and only for the client on screen.
  static func addressOffer(typed: String, clientName: String, client: ClientAddress?) -> ClientAddress? {
    guard let client, trimmed(typed).isEmpty, trimmed(clientName).lowercased() == client.name.lowercased() else { return nil }
    return client
  }
}
