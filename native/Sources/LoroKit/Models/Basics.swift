import Foundation

public enum Lang: String, Codable, CaseIterable, Sendable {
  case es, en
}

public enum DocKind: String, Codable, CaseIterable, Sendable {
  case invoice, estimate
}

/// Picks the Spanish or the English wording.
public struct Words: Sendable {
  public let lang: Lang
  public init(_ lang: Lang) { self.lang = lang }
  public var es: Bool { lang == .es }
  public func callAsFunction(_ es: String, _ en: String) -> String { lang == .es ? es : en }
}

public enum Greeting {
  /// "Buenos días", "Buenas tardes" or "Buenas noches" by the clock.
  public static func forHour(_ hour: Int, _ w: Words) -> String {
    switch hour {
    case 5..<12: w("Buenos días", "Good morning")
    case 12..<19: w("Buenas tardes", "Good afternoon")
    default: w("Buenas noches", "Good evening")
    }
  }
  public static func now(_ w: Words, name: String, date: Date = Date(), calendar: Calendar = .current) -> String {
    let g = forHour(calendar.component(.hour, from: date), w)
    let first = name.split(separator: " ").first.map(String.init) ?? ""
    return first.isEmpty ? g : "\(g), \(first)"
  }
}
