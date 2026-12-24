import Foundation

// "Mis precios": the contractor's own price list. Each line is a job and what he charges for one
// unit of it. Loro uses these before anything else he didn't say out loud; the multiplication
// (200 sq ft × $3) is done by the app, never guessed.

/// What a price is for one of.
public enum PriceUnit: String, Codable, CaseIterable, Sendable, Identifiable {
  /// The whole job, whatever its size.
  case job
  case hour, day
  /// Square foot, linear foot.
  case sqft, lf
  case room
  /// One of something: a window, a door, a fixture.
  case each

  public var id: String { rawValue }

  // A unit the app doesn't know yet (a newer server) reads as "the whole job" rather than failing.
  public init(from decoder: Decoder) throws {
    self = PriceUnit(rawValue: (try? decoder.singleValueContainer().decode(String.self)) ?? "") ?? .job
  }

  /// "por pie²", "la hora" — as it reads after a price: "$3.00 por pie²".
  public func per(_ lang: Lang) -> String {
    let es = lang == .es
    switch self {
    case .job: return es ? "por el trabajo" : "per job"
    case .hour: return es ? "la hora" : "per hour"
    case .day: return es ? "el día" : "per day"
    case .sqft: return es ? "por pie²" : "per sq ft"
    case .lf: return es ? "por pie lineal" : "per linear ft"
    case .room: return es ? "por cuarto" : "per room"
    case .each: return es ? "cada uno" : "each"
    }
  }
  /// The short name for a chooser: "Pie²", "Hora".
  public func name(_ lang: Lang) -> String {
    let es = lang == .es
    switch self {
    case .job: return es ? "Trabajo" : "Job"
    case .hour: return es ? "Hora" : "Hour"
    case .day: return es ? "Día" : "Day"
    case .sqft: return es ? "Pie²" : "Sq ft"
    case .lf: return es ? "Pie lineal" : "Linear ft"
    case .room: return es ? "Cuarto" : "Room"
    case .each: return es ? "Cada uno" : "Each"
    }
  }
}

/// A saved line of the price list.
public struct PriceItem: Codable, Equatable, Hashable, Identifiable, Sendable {
  public var id: String
  public var description: String
  public var unit: PriceUnit
  public var unitPriceCents: Int
  /// The trade it belongs to ("painting"), or "".
  public var trade: String
  public init(id: String, description: String, unit: PriceUnit, unitPriceCents: Int, trade: String = "") {
    self.id = id; self.description = description; self.unit = unit; self.unitPriceCents = unitPriceCents; self.trade = trade
  }
  /// "$3.00 por pie²"
  public func priceLine(_ lang: Lang) -> String { "\(Money.format(unitPriceCents, lang: lang)) \(unit.per(lang))" }
}

/// A common job for one of his trades, offered so he only has to fill in the number. Never a price.
public struct PriceStarter: Codable, Equatable, Hashable, Identifiable, Sendable {
  public var key: String
  public var description: String
  public var unit: PriceUnit
  public var trade: String
  public var id: String { key }
  public init(key: String, description: String, unit: PriceUnit, trade: String) {
    self.key = key; self.description = description; self.unit = unit; self.trade = trade
  }
}

/// GET /api/my-prices.
public struct MyPrices: Codable, Equatable, Sendable {
  public var items: [PriceItem]
  public var starters: [PriceStarter]
  public init(items: [PriceItem] = [], starters: [PriceStarter] = []) { self.items = items; self.starters = starters }
}

/// A line to save: with `id` it changes that line; without, it adds one (or updates the line with
/// the same description and unit).
public struct PriceDraft: Codable, Equatable, Hashable, Sendable {
  public var id: String?
  public var description: String
  public var unit: PriceUnit
  public var unitPriceCents: Int
  public var trade: String?
  public init(id: String? = nil, description: String, unit: PriceUnit, unitPriceCents: Int, trade: String? = nil) {
    self.id = id; self.description = description; self.unit = unit; self.unitPriceCents = unitPriceCents; self.trade = trade
  }
}
