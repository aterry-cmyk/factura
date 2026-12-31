import Foundation
import LoroKit

// "Mis precios" as plain rules: what a line on screen is, when it is complete, what gets sent,
// how lines Loro read are merged in, how the list is grouped. No screen, no server.

/// One line of the price list as it is on the screen: saved, being changed, or not saved yet.
public struct PriceLine: Identifiable, Equatable, Sendable {
  public var id: String
  /// The line as the server has it; nil for one that was never saved.
  public var saved: PriceItem?
  public var description: String
  /// Dollars as typed: "3", "65.50".
  public var price: String
  public var unit: PriceUnit
  /// The trade it belongs to ("painting"), or "".
  public var trade: String

  /// A saved line, as it came from the server.
  public init(_ item: PriceItem) {
    id = item.id; saved = item; description = item.description
    price = Money.fieldText(item.unitPriceCents); unit = item.unit; trade = item.trade
  }
  /// A new line, not saved yet.
  public init(description: String = "", price: String = "", unit: PriceUnit = .job, trade: String = "", id: String = "new-\(UUID().uuidString)") {
    self.id = id; saved = nil; self.description = description; self.price = price; self.unit = unit; self.trade = trade
  }

  public var isNew: Bool { saved == nil }
  /// The price in cents; nil until it is an amount above zero.
  public var cents: Int? { PricesLogic.cents(price) }
}

/// A run of lines under one heading: a trade, "General", or the ones not saved yet.
public struct PriceGroup: Identifiable, Equatable, Sendable {
  public var id: String
  public var title: String
  public var lines: [PriceLine]
}

public enum PricesLogic {
  /// The most one unit can cost: the same ceiling a document's line has.
  public static let maxCents = 100_000_000

  /// What a line still needs before it can be saved.
  public enum Missing: Hashable, Sendable {
    case description, price
    public func message(_ lang: Lang) -> String {
      let w = Words(lang)
      switch self {
      case .description: return w("Escribe el trabajo.", "Type the job.")
      case .price: return w("Pon un precio mayor que cero.", "Enter a price above zero.")
      }
    }
  }

  static func trimmed(_ s: String) -> String { s.trimmingCharacters(in: .whitespacesAndNewlines) }

  /// A typed price in cents: what `Money.parse` accepts, above zero, up to $1,000,000.
  public static func cents(_ text: String) -> Int? {
    guard let c = Money.parse(trimmed(text)), c > 0, c <= maxCents else { return nil }
    return c
  }

  /// What the number pad gives, made into a plain amount as it is typed. A comma is the decimal
  /// key on a phone set to Spanish (Spain), so it counts as the dot; "1,250" and "1,250.00"
  /// (pasted, with a thousands comma) lose the comma instead. Two decimals at most.
  public static func cleanPrice(_ text: String) -> String {
    var t = text
    if t.contains(",") {
      let thousands = t.contains(".") || t.range(of: #"^\D*\d{1,3}(,\d{3})+\D*$"#, options: .regularExpression) != nil
      t = t.replacingOccurrences(of: ",", with: thousands ? "" : ".")
    }
    var out = ""
    var decimals = -1
    for ch in t {
      if ch == "." {
        if decimals >= 0 { continue }
        decimals = 0
        out.append(ch)
      } else if ch.isASCII, ch.isNumber {
        if decimals >= 2 { continue }
        if decimals >= 0 { decimals += 1 }
        out.append(ch)
      }
    }
    return out
  }

  /// The price a row shows: whatever amount is typed, even one too big to save (the row says so).
  public static func shownCents(_ line: PriceLine) -> Int? {
    guard let c = Money.parse(trimmed(line.price)), c > 0 else { return nil }
    return c
  }

  // MARK: One line

  public static func missing(_ line: PriceLine) -> [Missing] {
    var out: [Missing] = []
    if trimmed(line.description).isEmpty { out.append(.description) }
    if line.cents == nil { out.append(.price) }
    return out
  }
  /// A description and a price above zero.
  public static func complete(_ line: PriceLine) -> Bool { missing(line).isEmpty }
  /// Nothing typed in it at all.
  public static func isBlank(_ line: PriceLine) -> Bool { trimmed(line.description).isEmpty && trimmed(line.price).isEmpty }

  /// True for a line the server doesn't have as it stands: new, or changed since it was saved.
  public static func changed(_ line: PriceLine) -> Bool {
    guard let s = line.saved else { return true }
    return trimmed(line.description) != s.description || line.unit != s.unit || Money.parse(trimmed(line.price)) != s.unitPriceCents
  }

  /// What goes to the server for a line: only when it is complete and not already saved that way.
  public static func draft(_ line: PriceLine) -> PriceDraft? {
    guard complete(line), changed(line), let cents = line.cents else { return nil }
    return PriceDraft(id: line.saved?.id, description: trimmed(line.description), unit: line.unit, unitPriceCents: cents, trade: line.trade.isEmpty ? nil : line.trade)
  }

  // MARK: Common jobs

  /// Two lines are the same job when the description and the unit match, whatever the capitals.
  public static func key(_ description: String, _ unit: PriceUnit) -> String {
    let words = description.lowercased().split(whereSeparator: \.isWhitespace).joined(separator: " ")
    return "\(words)|\(unit.rawValue)"
  }

  /// The common jobs still worth offering: the ones that aren't in the list already.
  public static func openStarters(_ starters: [PriceStarter], lines: [PriceLine]) -> [PriceStarter] {
    let have = Set(lines.map { key($0.description, $0.unit) })
    return starters.filter { !have.contains(key($0.description, $0.unit)) }
  }

  /// A common job with the price typed beside it, as a line to save. Nil until the price is one.
  public static func draft(_ starter: PriceStarter, price: String) -> PriceDraft? {
    guard let c = cents(price) else { return nil }
    return PriceDraft(description: starter.description, unit: starter.unit, unitPriceCents: c, trade: starter.trade.isEmpty ? nil : starter.trade)
  }

  /// Everything that would be saved right now: the complete, unsaved lines, then the common jobs
  /// that got a price. Incomplete ones are left out (and stay on screen).
  public static func drafts(_ lines: [PriceLine], starters: [PriceStarter] = [], prices: [String: String] = [:]) -> [PriceDraft] {
    lines.compactMap { draft($0) } + openStarters(starters, lines: lines).compactMap { draft($0, price: prices[$0.key] ?? "") }
  }

  // MARK: What Loro read

  /// Puts the lines Loro read into the list. A job already there (same description and unit) gets
  /// the new price instead of a second row; a new one is added, not saved, for him to check.
  public static func merge(_ read: [PriceDraft], into lines: [PriceLine], starters: [PriceStarter] = []) -> [PriceLine] {
    var out = lines
    for d in read {
      let name = trimmed(d.description)
      guard !name.isEmpty else { continue }
      let k = key(name, d.unit)
      let price = d.unitPriceCents > 0 ? Money.fieldText(d.unitPriceCents) : ""
      if let i = out.firstIndex(where: { key($0.description, $0.unit) == k }) {
        if out[i].cents != d.unitPriceCents { out[i].price = price }
      } else {
        let trade = d.trade ?? starters.first { key($0.description, $0.unit) == k }?.trade ?? ""
        out.append(PriceLine(description: name, price: price, unit: d.unit, trade: trade))
      }
    }
    return out
  }

  /// The list after the server answered. `keep` says which of the lines on screen stay as they
  /// are: after a save, the ones that weren't complete; after a refresh, everything not saved.
  public static func refreshed(_ lines: [PriceLine], with items: [PriceItem], keep: (PriceLine) -> Bool) -> [PriceLine] {
    var out: [PriceLine] = items.map { item in
      if var mine = lines.first(where: { $0.saved?.id == item.id }), changed(mine), keep(mine) {
        mine.saved = item
        return mine
      }
      return PriceLine(item)
    }
    out += lines.filter { $0.isNew && keep($0) }
    return out
  }

  // MARK: Groups

  /// The trades' names, by the ids the server uses (the same twelve the setup offers).
  static let trades: [(id: String, es: String, en: String)] = [
    ("painting", "Pintura", "Painting"), ("remodeling", "Remodelación", "Remodeling"), ("roofing", "Techos", "Roofing"),
    ("landscaping", "Jardinería", "Landscaping"), ("cleaning", "Limpieza", "Cleaning"), ("plumbing", "Plomería", "Plumbing"),
    ("electrical", "Electricidad", "Electrical"), ("flooring", "Pisos", "Flooring"), ("drywall", "Drywall", "Drywall"),
    ("hvac", "Aire acondicionado", "HVAC"), ("concrete", "Concreto", "Concrete"), ("other", "Otro", "Other"),
  ]
  public static var tradeIds: [String] { trades.map(\.id) }

  /// "Pintura" for "painting"; "General" for no trade or one the app doesn't know.
  public static func tradeName(_ id: String, _ lang: Lang) -> String {
    guard let t = trades.first(where: { $0.id == id }) else { return "General" }
    return lang == .es ? t.es : t.en
  }

  /// The list as the screen shows it: the lines not saved yet first (so what Loro just read is
  /// right there), then one group per trade in the trades' own order, then "General".
  public static func groups(_ lines: [PriceLine], lang: Lang) -> [PriceGroup] {
    var out: [PriceGroup] = []
    let fresh = lines.filter(\.isNew)
    if !fresh.isEmpty { out.append(PriceGroup(id: "new", title: Words(lang)("Nuevos", "New"), lines: fresh)) }
    let saved = lines.filter { !$0.isNew }
    for t in trades {
      let mine = saved.filter { $0.trade == t.id }
      if !mine.isEmpty { out.append(PriceGroup(id: t.id, title: tradeName(t.id, lang), lines: mine)) }
    }
    let rest = saved.filter { line in !trades.contains { $0.id == line.trade } }
    if !rest.isEmpty { out.append(PriceGroup(id: "general", title: "General", lines: rest)) }
    return out
  }

  // MARK: Loro's price guide

  /// A line of the list as the guide sees it: its name, its unit, and whether a price is typed.
  public static func guideRow(_ line: PriceLine) -> GuideLogic.Row {
    GuideLogic.Row(id: line.id, description: line.description, unit: line.unit, priced: !trimmed(line.price).isEmpty)
  }
  /// The same for a common job, with whatever is typed beside it.
  public static func guideRow(_ starter: PriceStarter, price: String) -> GuideLogic.Row {
    GuideLogic.Row(id: starterGuideId(starter), description: starter.description, unit: starter.unit, priced: !trimmed(price).isEmpty)
  }
  /// Where a common job stands in a list of rows (it has no line of its own until it is saved).
  public static func starterGuideId(_ starter: PriceStarter) -> String { "starter:\(starter.key)" }

  // MARK: Words

  /// Why reading failed, when it has its own sentence; nil for anything `Words.error` covers.
  public static func readFailure(_ error: Error, _ w: Words) -> String? {
    guard let e = error as? APIError else { return nil }
    if e.planBlock { return w.message(for: e.code) }
    if e.notSetUp { return w("Loro no está conectado todavía. Puedes escribir tus precios abajo.", "Loro isn't connected yet. You can type your prices below.") }
    if e.code == "not_understood" {
      return w("No encontré precios ahí. Dímelos con el trabajo y el precio: «pintura interior a 3 el pie».", "I couldn't find prices in that. Say the job and the price: “interior painting at 3 a foot”.")
    }
    return nil
  }
}
