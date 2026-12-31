import Foundation
import LoroKit
import Observation

// "¿Cuánto cobras?": the one setup step after the answers are saved. The server offers common jobs
// for the trades he just picked (a description and a unit, never a price); he fills in the numbers
// he wants, tells Loro some in a sentence, or adds one by hand. Everything here can be skipped.
// (The full list lives in the app's "Mis precios" screen, in LoroDocs; the two modules can't share
// code, so the few rules this step needs are written here too.)

/// One price being filled in during the setup.
public struct SetupPriceLine: Identifiable, Equatable, Sendable {
  public enum Origin: Sendable {
    /// A common job the server offered: the description and unit are given.
    case starter
    /// Loro read it from what he said.
    case read
    /// He is typing it himself: description, unit and price are all his.
    case typed
  }
  public var id: String
  public var description: String
  public var unit: PriceUnit
  /// Dollars as typed: "3", "65.50".
  public var price: String
  public var trade: String
  public var origin: Origin

  public init(description: String = "", unit: PriceUnit = .job, price: String = "", trade: String = "", origin: Origin = .typed, id: String = "new-\(UUID().uuidString)") {
    self.id = id; self.description = description; self.unit = unit; self.price = price; self.trade = trade; self.origin = origin
  }
  public init(_ starter: PriceStarter, price: String = "") {
    self.init(description: starter.description, unit: starter.unit, price: price, trade: starter.trade, origin: .starter, id: "starter-\(starter.key)")
  }
}

public enum SetupPrices {
  /// The most one unit can cost: the same ceiling a document's line has.
  public static let maxCents = 100_000_000

  /// A typed price in cents: what `Money.parse` accepts, above zero, up to $1,000,000.
  public static func cents(_ text: String) -> Int? {
    guard let c = Money.parse(text.trimmingCharacters(in: .whitespaces)), c > 0, c <= maxCents else { return nil }
    return c
  }

  /// What the number pad gives, as a plain amount: a comma is the decimal key on some phones
  /// (unless it's clearly a thousands comma, "1,250"), digits and one dot only, two decimals.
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

  /// A description and a price above zero: worth saving.
  public static func complete(_ line: SetupPriceLine) -> Bool {
    !Setup.blank(line.description) && cents(line.price) != nil
  }

  /// A price was typed, but it isn't one (zero, or too big).
  public static func badPrice(_ line: SetupPriceLine) -> Bool {
    !Setup.blank(line.price) && cents(line.price) == nil
  }

  /// What Next saves: the complete lines only. An empty list means "just move on".
  public static func drafts(_ lines: [SetupPriceLine]) -> [PriceDraft] {
    lines.compactMap { line in
      guard complete(line), let c = cents(line.price) else { return nil }
      return PriceDraft(description: line.description.trimmingCharacters(in: .whitespacesAndNewlines), unit: line.unit, unitPriceCents: c, trade: line.trade.isEmpty ? nil : line.trade)
    }
  }

  /// Two lines are the same job when the description and the unit match, whatever the capitals.
  static func key(_ description: String, _ unit: PriceUnit) -> String {
    "\(description.lowercased().split(whereSeparator: \.isWhitespace).joined(separator: " "))|\(unit.rawValue)"
  }

  /// Puts what Loro read on the step: a job already listed (a common job, or one he added) gets
  /// its price filled in; anything else becomes a new line.
  public static func merge(_ read: [PriceDraft], into lines: [SetupPriceLine]) -> [SetupPriceLine] {
    var out = lines
    for d in read {
      let name = d.description.trimmingCharacters(in: .whitespacesAndNewlines)
      guard !name.isEmpty else { continue }
      let price = d.unitPriceCents > 0 ? Money.fieldText(d.unitPriceCents) : ""
      if let i = out.firstIndex(where: { key($0.description, $0.unit) == key(name, d.unit) }) {
        out[i].price = price
      } else {
        out.append(SetupPriceLine(description: name, unit: d.unit, price: price, trade: d.trade ?? "", origin: .read))
      }
    }
    return out
  }

  /// A line of the step as Loro's price guide sees it: its name, its unit, whether a price is typed.
  public static func guideRow(_ line: SetupPriceLine) -> GuideLogic.Row {
    GuideLogic.Row(id: line.id, description: line.description, unit: line.unit, priced: !Setup.blank(line.price))
  }

  /// Why reading failed, in words (the same sentences as the "Mis precios" screen).
  public static func readFailure(_ error: Error, lang: Lang) -> String {
    let w = Words(lang)
    guard let e = error as? APIError else { return w.generic }
    if e.planBlock { return w.message(for: e.code) }
    if e.notSetUp { return w("Loro no está conectado todavía. Puedes escribir tus precios abajo.", "Loro isn't connected yet. You can type your prices below.") }
    if e.code == "not_understood" {
      return w("No encontré precios ahí. Dímelos con el trabajo y el precio: «pintura interior a 3 el pie».", "I couldn't find prices in that. Say the job and the price: “interior painting at 3 a foot”.")
    }
    return w.error(e)
  }
}

/// The state of the prices step.
@MainActor
@Observable
public final class SetupPricesModel {
  public enum Load: Sendable { case idle, loading, ready, failed }

  public let service: LoroService
  /// Whether the common jobs have been asked for, and how that went.
  public private(set) var load: Load
  /// The common jobs, then whatever Loro read or he added.
  public var lines: [SetupPriceLine]
  /// What he typed or dictated for Loro to read.
  public var text: String
  public private(set) var reading = false
  public private(set) var readError: String?
  public private(set) var saving = false
  public private(set) var saveError: String?
  /// Called with any failed call, so the app can notice an ended session.
  public var onError: ((Error) -> Void)?
  /// Loro's price guide, by the job's name and unit it was asked for (`GuideLogic.key`).
  public private(set) var guides: [String: PriceGuideView] = [:]
  /// His state, as the guide's last answer gave it ("MD"), or "".
  public private(set) var guideState = ""
  /// Why the guide didn't come, in a sentence.
  public private(set) var guideError: String?

  /// `starters` (or `lines`) draws the step already loaded; `loadFailed` draws it without the
  /// common jobs. With neither, `loadStarters()` asks the server the first time the step shows.
  public init(service: LoroService, starters: [PriceStarter]? = nil, lines: [SetupPriceLine]? = nil, text: String = "", loadFailed: Bool = false) {
    self.service = service
    self.lines = lines ?? (starters ?? []).map { SetupPriceLine($0) }
    self.text = text
    load = loadFailed ? .failed : (starters != nil || lines != nil ? .ready : .idle)
  }

  public var busy: Bool { load == .loading || reading || saving }
  public var canRead: Bool { !reading && !Setup.blank(text) }

  /// Asks for the common jobs of the trades he picked. Once: coming back to the step keeps what he typed.
  public func loadStarters() async {
    guard load == .idle else { return }
    load = .loading
    do {
      let mine = try await service.myPrices()
      let have = Set(lines.map { SetupPrices.key($0.description, $0.unit) })
      lines = mine.starters.map { SetupPriceLine($0) }.filter { !have.contains(SetupPrices.key($0.description, $0.unit)) } + lines
      load = .ready
    } catch {
      // Without them the step still works: he can tell Loro, or add a price by hand.
      onError?(error)
      load = .failed
    }
  }

  /// Sends what he typed or dictated to be read into lines. Nothing is saved yet.
  public func read(lang: Lang) async {
    let said = text.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !said.isEmpty, !reading else { return }
    reading = true
    readError = nil
    defer { reading = false }
    do {
      let found = try await service.readMyPrices(said)
      guard found.contains(where: { !Setup.blank($0.description) }) else {
        readError = SetupPrices.readFailure(APIError(code: "not_understood", status: 422), lang: lang)
        Haptic.warning()
        return
      }
      lines = SetupPrices.merge(found, into: lines)
      text = ""
      Haptic.select()
    } catch {
      onError?(error)
      readError = SetupPrices.readFailure(error, lang: lang)
      Haptic.error()
    }
  }

  // MARK: Loro's price guide

  /// What shows under a line: nil when nothing was asked for this name and this unit.
  public func guide(for line: SetupPriceLine) -> PriceGuideView? { guides[GuideLogic.key(line.description, line.unit)] }
  private var guideRows: [GuideLogic.Row] { lines.map(SetupPrices.guideRow) }
  private func view(_ row: GuideLogic.Row) -> PriceGuideView? { guides[GuideLogic.key(row.description, row.unit)] }
  /// The button shows once a line has a job name to ask about.
  public var offersGuide: Bool { guideRows.contains { GuideLogic.askable($0.description) } }
  public var guideBusy: Bool { guideRows.contains { view($0) == .busy } }
  /// Something is left to ask (every line with a name already has its guide otherwise).
  public var canAskGuide: Bool { !guideBusy && !GuideLogic.toAsk(guideRows) { self.view($0) != nil }.isEmpty }
  /// A guide is on screen: the one caution goes at the foot.
  public var showsGuideCaution: Bool { lines.contains { guide(for: $0)?.found == true } }

  /// "Guía de precios de Loro": one question for the lines that have a job name and no guide yet,
  /// the ones without a price first, twelve at most (tap again for the rest). It only guides:
  /// nothing is filled in or saved.
  public func askGuide(lang: Lang) async {
    let ask = GuideLogic.toAsk(guideRows) { self.view($0) != nil }
    guard !ask.isEmpty else { return }
    guideError = nil
    let keys = ask.map { GuideLogic.key($0.description, $0.unit) }
    for k in keys { guides[k] = .busy }
    do {
      let answer = try await service.priceGuide(GuideLogic.asks(ask))
      guideState = answer.state
      for (i, k) in keys.enumerated() {
        guides[k] = answer.guide(i).map { .ok(guide: $0, yours: answer.own(i)) } ?? PriceGuideView.none
      }
      Haptic.select()
    } catch {
      for k in keys where guides[k] == .busy { guides[k] = nil }
      onError?(error)
      guideError = GuideLogic.failure(error, lang)
      Haptic.error()
    }
  }

  /// One of the guide's amounts was tapped: it goes in the line's price box. Saved with Next, like the rest.
  public func useGuide(_ cents: Int, line id: String) {
    guard let i = lines.firstIndex(where: { $0.id == id }) else { return }
    lines[i].price = Money.fieldText(cents)
  }

  /// "Agregar un precio": an empty line to type.
  @discardableResult
  public func add() -> String {
    let line = SetupPriceLine()
    lines.append(line)
    return line.id
  }

  public func remove(_ id: String) {
    lines.removeAll { $0.id == id }
  }

  /// Saves the complete lines. True when the setup can move on: saved, or nothing to save.
  public func save(lang: Lang) async -> Bool {
    guard !saving else { return false }
    let sending = SetupPrices.drafts(lines)
    saveError = nil
    guard !sending.isEmpty else { return true }
    saving = true
    defer { saving = false }
    do {
      _ = try await service.saveMyPrices(sending)
      return true
    } catch {
      onError?(error)
      let w = Words(lang)
      let why = (error as? APIError).map { $0.notSetUp ? w("Tus precios todavía no se pueden guardar aquí.", "Your prices can't be saved here yet.") : w.error($0) } ?? w.generic
      saveError = "\(why) \(w("Intenta otra vez, o toca Saltar y ponlos después en Más › Mis precios.", "Try again, or tap Skip and add them later in More › My prices."))"
      return false
    }
  }
}
