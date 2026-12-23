import Foundation

// Money, the same way the server does it (lib/money.ts): whole cents, rounded once per line.

public enum Money {
  public static func lineTotal(quantity: Double, unitPriceCents: Int) -> Int {
    Int((quantity * Double(unitPriceCents)).rounded())
  }

  public struct Totals: Equatable, Sendable {
    public var subtotalCents: Int
    public var taxCents: Int
    public var totalCents: Int
  }

  public static func totals(_ lines: [(quantity: Double, unitPriceCents: Int)], taxRate: Double) -> Totals {
    let subtotal = lines.reduce(0) { $0 + lineTotal(quantity: $1.quantity, unitPriceCents: $1.unitPriceCents) }
    let tax = Int((Double(subtotal) * taxRate / 100).rounded())
    return Totals(subtotalCents: subtotal, taxCents: tax, totalCents: subtotal + tax)
  }

  /// "$1,350.00"; with `whole`, "$1,350" when there are no cents (the way Loro says a total).
  public static func format(_ cents: Int, lang: Lang = .es, whole: Bool = false) -> String {
    let f = NumberFormatter()
    f.numberStyle = .currency
    f.currencyCode = "USD"
    f.currencySymbol = "$"
    f.locale = Locale(identifier: lang == .es ? "es_US" : "en_US")
    let noCents = whole && cents % 100 == 0
    f.minimumFractionDigits = noCents ? 0 : 2
    f.maximumFractionDigits = noCents ? 0 : 2
    return f.string(from: NSNumber(value: Double(cents) / 100)) ?? "$\(cents / 100)"
  }

  /// Reads what a person types as a price: "$2,200", "49.5", "1 350.00". Nil when it isn't one.
  public static func parse(_ text: String) -> Int? {
    let cleaned = text.replacingOccurrences(of: "$", with: "").replacingOccurrences(of: ",", with: "").replacingOccurrences(of: " ", with: "")
    guard !cleaned.isEmpty, cleaned.range(of: #"^\d{0,9}(\.\d{0,2})?$"#, options: .regularExpression) != nil, cleaned != "." else { return nil }
    guard let value = Decimal(string: cleaned) else { return nil }
    return NSDecimalNumber(decimal: value * 100).rounding(accordingToBehavior: nil).intValue
  }

  /// The text for a price field: "2200" or "49.50".
  public static func fieldText(_ cents: Int) -> String {
    cents % 100 == 0 ? String(cents / 100) : String(format: "%d.%02d", cents / 100, cents % 100)
  }
}

public enum Phone {
  /// The ten digits of a US number, or nil: "(703) 555-0123", "+1 703 555 0123" → "7035550123".
  public static func digits(_ text: String) -> String? {
    var d = text.filter(\.isNumber)
    if d.count == 11, d.hasPrefix("1") { d.removeFirst() }
    return d.count == 10 ? d : nil
  }
  public static func valid(_ text: String) -> Bool { digits(text) != nil }
  /// "(703) 555-0123" from whatever is stored; the input back when it isn't a US number.
  public static func pretty(_ text: String) -> String {
    guard let d = digits(text) else { return text }
    let a = d.prefix(3), b = d.dropFirst(3).prefix(3), c = d.suffix(4)
    return "(\(a)) \(b)-\(c)"
  }
}

public enum Email {
  public static func valid(_ text: String) -> Bool {
    text.trimmingCharacters(in: .whitespaces).range(of: #"^[^@\s]+@[^@\s]+\.[^@\s]{2,}$"#, options: .regularExpression) != nil
  }
}

public enum Dates {
  /// "7 de enero de 2027" / "January 7, 2027" from "2027-01-07".
  public static func long(_ iso: String, lang: Lang) -> String {
    guard let d = day(iso) else { return iso }
    let f = DateFormatter()
    f.locale = Locale(identifier: lang == .es ? "es_US" : "en_US")
    f.timeZone = TimeZone(identifier: "UTC")
    f.dateStyle = .long
    return f.string(from: d)
  }
  /// "7 ene" / "Jan 7".
  public static func short(_ iso: String, lang: Lang) -> String {
    guard let d = day(iso) else { return iso }
    let f = DateFormatter()
    f.locale = Locale(identifier: lang == .es ? "es_US" : "en_US")
    f.timeZone = TimeZone(identifier: "UTC")
    f.setLocalizedDateFormatFromTemplate("MMMd")
    return f.string(from: d)
  }
  public static func day(_ iso: String) -> Date? {
    let f = DateFormatter()
    f.locale = Locale(identifier: "en_US_POSIX")
    f.timeZone = TimeZone(identifier: "UTC")
    f.dateFormat = "yyyy-MM-dd"
    return f.date(from: String(iso.prefix(10)))
  }
  /// "hace 2 h", "ayer", "hace 3 días" from an ISO timestamp.
  public static func ago(_ isoTime: String, lang: Lang, now: Date = Date()) -> String {
    let f = ISO8601DateFormatter()
    f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    let g = ISO8601DateFormatter()
    guard let d = f.date(from: isoTime) ?? g.date(from: isoTime) else { return "" }
    let r = RelativeDateTimeFormatter()
    r.locale = Locale(identifier: lang == .es ? "es_US" : "en_US")
    r.unitsStyle = .short
    return r.localizedString(for: d, relativeTo: now)
  }
}
