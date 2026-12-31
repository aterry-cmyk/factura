import Foundation

// Loro's price guide: what contractors in his state typically charge for a job, as a range to
// decide with. It never sets a price: the number in the box is the one he types or taps.
// The rules here are the website's (lib/price-guide.ts), number for number, with no screen and no
// server, so they can be checked (`swift run LoroChecks`).

/// The typical range for ONE unit of a job, and a short line about what moves it.
public struct PriceGuide: Codable, Equatable, Hashable, Sendable {
  public var lowCents: Int
  public var highCents: Int
  public var note: String
  public init(lowCents: Int, highCents: Int, note: String = "") { self.lowCents = lowCents; self.highCents = highCents; self.note = note }
  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    lowCents = try c.decode(Int.self, forKey: .lowCents)
    highCents = try c.decode(Int.self, forKey: .highCents)
    note = (try? c.decode(String.self, forKey: .note)) ?? ""
  }
  /// A range someone can read: above zero, and not upside down.
  public var usable: Bool { lowCents > 0 && highCents >= lowCents }
}

/// His own number for the same job, word for word: from his price list, or what he charged before.
public struct OwnPrice: Codable, Equatable, Hashable, Sendable {
  public var cents: Int
  public var unit: PriceUnit
  /// "list" (his price list) or "past" (an earlier document; always for the whole job).
  public var from: String
  public init(cents: Int, unit: PriceUnit, from: String) { self.cents = cents; self.unit = unit; self.from = from }
  public var fromList: Bool { from == "list" }
}

/// One job to ask about (POST /api/prices/guide). The answer is always for one unit.
public struct GuideAsk: Codable, Equatable, Hashable, Sendable {
  public var description: String
  public var unit: PriceUnit
  /// A document line's quantity, when it isn't 1. Left out otherwise.
  public var quantity: Double?
  public init(description: String, unit: PriceUnit, quantity: Double? = nil) { self.description = description; self.unit = unit; self.quantity = quantity }
}

/// What the guide answers: `guides[i]` and `yours[i]` are for the i-th job asked about.
public struct GuideAnswer: Decodable, Equatable, Sendable {
  /// Nil where Loro has no guide for that job with that unit.
  public var guides: [PriceGuide?]
  /// Nil where he has no number of his own for that job.
  public var yours: [OwnPrice?]
  /// His state ("MD"), or "".
  public var state: String
  public init(guides: [PriceGuide?], yours: [OwnPrice?] = [], state: String = "") { self.guides = guides; self.yours = yours; self.state = state }

  /// Anything in a list that doesn't read as what it should be counts as "none", not as a failure.
  private struct Maybe<T: Decodable>: Decodable {
    var value: T?
    init(from decoder: Decoder) throws { value = try? T(from: decoder) }
  }
  private enum Keys: String, CodingKey { case guides, yours, state }
  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: Keys.self)
    guides = try c.decode([Maybe<PriceGuide>].self, forKey: .guides).map { g in g.value.flatMap { $0.usable ? $0 : nil } }
    yours = ((try? c.decode([Maybe<OwnPrice>].self, forKey: .yours)) ?? []).map { o in o.value.flatMap { $0.cents > 0 ? $0 : nil } }
    state = (try? c.decode(String.self, forKey: .state)) ?? ""
  }
  public func guide(_ i: Int) -> PriceGuide? { guides.indices.contains(i) ? guides[i] : nil }
  public func own(_ i: Int) -> OwnPrice? { yours.indices.contains(i) ? yours[i] : nil }
}

/// Loro's guide for one job of a price list: he is looking, he has none to give, or the range.
/// A list keeps these by the job's name and unit (`GuideLogic.key`), so a guide belongs to exactly
/// what it was asked for: change the name or the unit and the line has no guide.
public enum PriceGuideView: Hashable, Sendable {
  case busy
  case none
  case ok(guide: PriceGuide, yours: OwnPrice?)
  public var found: Bool { if case .ok = self { return true } else { return false } }
}

public enum GuideLogic {
  /// How many jobs one question to Loro carries.
  public static let atOnce = 12
  /// A job needs at least this many characters to be asked about.
  public static let minChars = 3

  // MARK: His price against the guide

  public enum Against: Hashable, Sendable { case low, high, ok }

  /// Where a price sits against the guide: far under (less than 60% of the low end), far over
  /// (more than 160% of the high end), or within reason.
  public static func against(_ cents: Int, _ g: PriceGuide) -> Against {
    if Double(cents) < Double(g.lowCents) * 0.6 { return .low }
    if Double(cents) > Double(g.highCents) * 1.6 { return .high }
    return .ok
  }

  /// The middle of the range as a price someone would quote: quarters under $10, dollars under
  /// $100, fives under $1,000, twenty-fives above; never outside the range.
  public static func mid(_ g: PriceGuide) -> Int {
    let mid = Double(g.lowCents + g.highCents) / 2
    let step: Double = mid < 1000 ? 25 : mid < 10_000 ? 100 : mid < 100_000 ? 500 : 2500
    // Halves round up, the way the website's Math.round does.
    let rounded = Int((mid / step + 0.5).rounded(.down) * step)
    return min(g.highCents, max(g.lowCents, rounded))
  }

  /// The amounts to tap: the low end, the round middle, the high end, each once.
  public static func amounts(_ g: PriceGuide) -> [Int] {
    var out: [Int] = []
    for c in [g.lowCents, mid(g), g.highCents] where !out.contains(c) { out.append(c) }
    return out
  }

  // MARK: Which guide belongs to which line

  /// A job without stray spaces: "  Pintura   interior " → "Pintura interior".
  public static func job(_ description: String) -> String {
    description.split(whereSeparator: \.isWhitespace).joined(separator: " ")
  }
  /// Enough of a job name to ask about.
  public static func askable(_ description: String) -> Bool { job(description).count >= minChars }

  /// What a guide in the price list was asked for: the job's name and its unit. Change either and
  /// the guide no longer belongs to the line.
  public static func key(_ description: String, _ unit: PriceUnit) -> String {
    "\(description.trimmingCharacters(in: .whitespacesAndNewlines).lowercased())|\(unit.rawValue)"
  }
  /// What a guide on a document's line was asked for: the description and the quantity.
  public static func lineKey(_ description: String, quantity: Double) -> String {
    "\(job(description).lowercased())|\(numberText(quantity))"
  }
  /// The quantity a document line counts as: what is typed, or 1 when it is empty, zero or not a number.
  public static func quantity(_ value: Double?) -> Double {
    guard let value, value.isFinite, value != 0 else { return 1 }
    return value
  }
  /// The quantity to send with a line: only when it is above zero and isn't 1.
  public static func askedQuantity(_ quantity: Double) -> Double? { quantity > 0 && quantity != 1 ? quantity : nil }
  private static func numberText(_ v: Double) -> String { v == v.rounded() && abs(v) < 1e15 ? String(Int(v)) : "\(v)" }

  /// A line of a list as the guide sees it.
  public struct Row: Hashable, Sendable {
    public var id: String
    public var description: String
    public var unit: PriceUnit
    /// Something is typed in its price box.
    public var priced: Bool
    public init(id: String, description: String, unit: PriceUnit, priced: Bool) { self.id = id; self.description = description; self.unit = unit; self.priced = priced }
  }

  /// The lines one tap asks about: the ones with a job name and no guide yet, the ones without a
  /// price first, twelve at most (tap again for the rest).
  public static func toAsk(_ rows: [Row], has: (Row) -> Bool) -> [Row] {
    let open = rows.filter { askable($0.description) && !has($0) }
    return Array((open.filter { !$0.priced } + open.filter(\.priced)).prefix(atOnce))
  }
  /// The body for those lines.
  public static func asks(_ rows: [Row]) -> [GuideAsk] {
    rows.map { GuideAsk(description: $0.description.trimmingCharacters(in: .whitespacesAndNewlines), unit: $0.unit) }
  }

  // MARK: Words (the website's, lib/price-guide.ts and its two screens)

  /// "$2.50", "$450": no ".00" on whole dollars.
  public static func money(_ cents: Int, _ lang: Lang) -> String { Money.format(cents, lang: lang, whole: true) }

  /// "por pie²", "por hora": the unit as it reads after a range.
  public static func per(_ unit: PriceUnit, _ lang: Lang) -> String {
    let es = lang == .es
    switch unit {
    case .job: return es ? "por trabajo" : "per job"
    case .hour: return es ? "por hora" : "per hour"
    case .day: return es ? "por día" : "per day"
    case .sqft: return es ? "por pie²" : "per sq ft"
    case .lf: return es ? "por pie lineal" : "per linear ft"
    case .room: return es ? "por cuarto" : "per room"
    case .each: return es ? "cada uno" : "each"
    }
  }
  private static func place(_ state: String, _ lang: Lang) -> String {
    state.isEmpty ? "" : (lang == .es ? " en \(state)" : " in \(state)")
  }

  /// "$2.50–$4.50 por pie² en MD": the range in the price list.
  public static func range(_ g: PriceGuide, unit: PriceUnit, state: String, lang: Lang) -> String {
    "\(money(g.lowCents, lang))–\(money(g.highCents, lang)) \(per(unit, lang))\(place(state, lang))"
  }
  /// "$1,800–$3,200 en MD" on a document's line; " por unidad" after the range when there are several.
  public static func lineRange(_ g: PriceGuide, quantity: Double, state: String, lang: Lang) -> String {
    let each = quantity > 0 && quantity != 1 ? (lang == .es ? " por unidad" : " per unit") : ""
    return "\(money(g.lowCents, lang))–\(money(g.highCents, lang))\(each)\(place(state, lang))"
  }
  /// "Lo típico: $2.50–$4.50 por pie² en MD." and what follows it, for a line of a price list.
  /// His own number is only said when it comes from an earlier document: his list is the screen
  /// he is looking at.
  public static func listWords(_ guide: PriceGuide, yours: OwnPrice?, unit: PriceUnit, state: String, lang: Lang) -> (typical: String, more: String) {
    let past = yours.flatMap { $0.fromList ? nil : ownText($0, lang) } ?? ""
    return (typical(range(guide, unit: unit, state: state, lang: lang), lang), [guide.note, past].filter { !$0.isEmpty }.joined(separator: " "))
  }
  /// "Lo típico: $2.50–$4.50 por pie² en MD." The part that is read first.
  public static func typical(_ range: String, _ lang: Lang) -> String { "\(lang == .es ? "Lo típico" : "Typical"): \(range)." }

  /// What Loro says when his price is far from the guide; nil when it is within reason.
  public static func warning(_ cents: Int, _ g: PriceGuide, _ lang: Lang) -> String? {
    switch against(cents, g) {
    case .low: return lang == .es ? "Tu precio está muy por debajo de lo típico. Revisa que cubra tu tiempo y los materiales." : "Your price is well under what's typical. Check that it covers your time and materials."
    case .high: return lang == .es ? "Tu precio está muy por encima de lo típico. Si es por algo especial del trabajo, dilo en el detalle." : "Your price is well over what's typical. If the job calls for it, say why in the detail."
    case .ok: return nil
    }
  }

  /// "En tu lista: $3 por pie²." / "Cobraste $2,200 por esto antes.": his own number, said plainly.
  public static func ownText(_ o: OwnPrice, _ lang: Lang) -> String {
    let m = money(o.cents, lang)
    if o.fromList { return lang == .es ? "En tu lista: \(m) \(per(o.unit, lang))." : "On your list: \(m) \(per(o.unit, lang))." }
    return lang == .es ? "Cobraste \(m) por esto antes." : "You charged \(m) for this before."
  }

  /// The button on each group of the price list.
  public static func button(_ lang: Lang) -> String { lang == .es ? "Guía de precios de Loro" : "Loro's price guide" }
  /// The quiet link under a document's line.
  public static func ask(_ lang: Lang) -> String { lang == .es ? "¿Cuánto cobrar?" : "What to charge?" }
  public static func checking(_ lang: Lang) -> String { lang == .es ? "Loro está viendo qué se cobra…" : "Loro is checking what's typical…" }
  /// No guide for a line of the price list.
  public static func noneForUnit(_ lang: Lang) -> String {
    lang == .es ? "Loro no tiene una guía para este trabajo con esta unidad." : "Loro has no guide for this job with this unit."
  }
  /// No guide for a document's line.
  public static func noneForLine(_ lang: Lang) -> String {
    lang == .es ? "Loro no tiene una guía para este trabajo. Descríbelo con más detalle y pregunta otra vez." : "Loro has no guide for this job. Describe it in more detail and ask again."
  }
  /// The one caution at the foot of the price list, once a guide is on screen.
  public static func caution(_ lang: Lang) -> String {
    lang == .es ? "La guía es lo que se cobra normalmente por un trabajo así, según Loro. No es una cotización: tu precio lo decides tú."
      : "The guide is what's normally charged for a job like this, according to Loro. It isn't a quote: you decide your price."
  }
  /// The same caution, under a document's line.
  public static func lineCaution(_ lang: Lang) -> String {
    lang == .es ? "Es una guía de Loro, no una cotización: tu precio lo decides tú." : "This is Loro's guide, not a quote: you decide your price."
  }
  public static func use(_ cents: Int, _ lang: Lang) -> String {
    lang == .es ? "Usar \(Money.format(cents, lang: lang))" : "Use \(Money.format(cents, lang: lang))"
  }

  /// Why the guide didn't come, in a sentence: the plan's own words on a limit, "Loro isn't
  /// connected" when the AI isn't set up, "not available yet" from a server that has no guide.
  public static func failure(_ error: Error, _ lang: Lang) -> String {
    let w = Words(lang)
    let e = (error as? APIError) ?? APIError(code: "failed")
    if e.planBlock { return w.message(for: e.code) }
    if e.notSetUp { return w.message(for: e.code == "ai_key" ? "ai_key" : "ai_setup") }
    if e.status == 404 || e.status == 405 { return w.notYet }
    if e.code == "offline" { return w.message(for: "offline") }
    return w("Loro no pudo dar la guía esta vez. Intenta otra vez.", "Loro couldn't give the guide this time. Try again.")
  }
}
