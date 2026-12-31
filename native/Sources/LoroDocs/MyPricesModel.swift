import Foundation
import LoroKit
import Observation

// What the "Mis precios" screen knows: his saved lines, the ones he is changing or adding, the
// common jobs offered for his trades, and what he told Loro to read. Nothing is saved until he
// presses Guardar; removing a saved line is the one thing that goes to the server on its own.

@MainActor
@Observable
public final class MyPricesModel {
  public enum Phase: Hashable {
    /// First load: nothing to show yet.
    case loading
    case ready
    /// The first load failed; the sentence to show.
    case failed(String)
  }

  /// A sentence above the main button: saved, or why not.
  public struct Notice: Hashable, Sendable {
    public var ok: Bool
    public var text: String
    public init(ok: Bool, text: String) { self.ok = ok; self.text = text }
  }

  public let service: LoroService
  public var lang: Lang
  /// Turns a failed call into a sentence. Pass `app.handle` so an ended session signs the app out.
  private let explainer: ((Error) -> String)?
  private func explain(_ error: Error) -> String { explainer?(error) ?? Words(lang).error(error) }

  public private(set) var phase: Phase
  /// Every line on screen: saved, changed, and not saved yet. The screen edits them in place.
  public var lines: [PriceLine]
  /// The common jobs the server offers for his trades (a description and a unit, never a price).
  public private(set) var starters: [PriceStarter]
  /// What he typed beside a common job, by the job's key.
  public var starterPrices: [String: String]
  /// What he typed or dictated for Loro to read.
  public var text: String
  public private(set) var reading = false
  public private(set) var readError: String?
  /// The line open for editing, if any.
  public private(set) var editing: String?
  public private(set) var saving = false
  /// The saved line being removed right now.
  public private(set) var removing: String?
  public private(set) var notice: Notice?
  /// Guardar was pressed while some lines were incomplete: they now say what they need.
  public private(set) var triedSave = false
  /// Loro's price guide, by the job's name and unit it was asked for (`GuideLogic.key`).
  public private(set) var guides: [String: PriceGuideView] = [:]
  /// His state, as the guide's last answer gave it ("MD"), or "".
  public private(set) var guideState = ""
  /// How long "Guardado" stays up.
  public var noticeSeconds: Double = 2.5
  private var noticeTask: Task<Void, Never>?

  /// `preloaded` draws a known list at once (pictures, or one kept from before); without it the
  /// screen shows its loading shape until `load()` answers. `failed` opens on the error page.
  public init(service: LoroService, lang: Lang = .es, preloaded: MyPrices? = nil, failed: String? = nil, explain: ((Error) -> String)? = nil) {
    self.service = service
    self.lang = lang
    self.explainer = explain
    lines = (preloaded?.items ?? []).map(PriceLine.init)
    starters = preloaded?.starters ?? []
    starterPrices = [:]
    text = ""
    if let failed { phase = .failed(failed) } else { phase = preloaded == nil ? .loading : .ready }
  }

  private var w: Words { Words(lang) }

  // MARK: What the screen shows

  public var groups: [PriceGroup] { PricesLogic.groups(lines, lang: lang) }
  /// The common jobs not in his list yet.
  public var openStarters: [PriceStarter] { PricesLogic.openStarters(starters, lines: lines) }
  /// How many prices he has saved: what "Más" shows beside "Mis precios".
  public var savedCount: Int { lines.filter { !$0.isNew }.count }
  /// What Guardar would send right now.
  public var pending: [PriceDraft] { PricesLogic.drafts(lines, starters: starters, prices: starterPrices) }
  public var canSave: Bool { !saving && !pending.isEmpty }
  public var canRead: Bool { !reading && !PricesLogic.trimmed(text).isEmpty }

  /// What a line still needs, once it is fair to say so: after Guardar left it behind, or as soon
  /// as he has closed it half-filled.
  public func missing(_ line: PriceLine) -> [PricesLogic.Missing] {
    guard PricesLogic.changed(line), !PricesLogic.isBlank(line) else { return [] }
    if editing == line.id && !triedSave { return [] }
    return PricesLogic.missing(line)
  }

  /// The sentence under a common job's price when what's typed there isn't a price.
  public func starterProblem(_ starter: PriceStarter) -> String? {
    let typed = PricesLogic.trimmed(starterPrices[starter.key] ?? "")
    guard !typed.isEmpty, PricesLogic.cents(typed) == nil else { return nil }
    return PricesLogic.Missing.price.message(lang)
  }

  // MARK: Loro's price guide

  /// What shows under a line: nil when nothing was asked for this name and this unit.
  public func guide(for line: PriceLine) -> PriceGuideView? { guides[GuideLogic.key(line.description, line.unit)] }
  public func guide(for starter: PriceStarter) -> PriceGuideView? { guides[GuideLogic.key(starter.description, starter.unit)] }
  private func rows(_ group: PriceGroup) -> [GuideLogic.Row] { group.lines.map(PricesLogic.guideRow) }
  private var starterRows: [GuideLogic.Row] { openStarters.map { PricesLogic.guideRow($0, price: starterPrices[$0.key] ?? "") } }
  private func view(_ row: GuideLogic.Row) -> PriceGuideView? { guides[GuideLogic.key(row.description, row.unit)] }
  private func shown(_ row: GuideLogic.Row) -> Bool { view(row) != nil }

  /// The button shows on a group once one of its lines has a job name to ask about.
  public func offersGuide(_ group: PriceGroup) -> Bool { rows(group).contains { GuideLogic.askable($0.description) } }
  public var offersStarterGuide: Bool { starterRows.contains { GuideLogic.askable($0.description) } }
  /// Loro is looking for some line of this group.
  public func guideBusy(_ group: PriceGroup) -> Bool { rows(group).contains { view($0) == .busy } }
  public var starterGuideBusy: Bool { starterRows.contains { view($0) == .busy } }
  /// Something is left to ask in this group (every line with a name already has its guide otherwise).
  public func canAskGuide(_ group: PriceGroup) -> Bool { !guideBusy(group) && !GuideLogic.toAsk(rows(group), has: shown).isEmpty }
  public var canAskStarterGuide: Bool { !starterGuideBusy && !GuideLogic.toAsk(starterRows, has: shown).isEmpty }
  /// A guide is on screen: the one caution goes at the foot of the list.
  public var showsGuideCaution: Bool {
    lines.contains { guide(for: $0)?.found == true } || openStarters.contains { guide(for: $0)?.found == true }
  }

  /// "Guía de precios de Loro" on a group: one question for its lines that have a job name and
  /// no guide yet, the ones without a price first, twelve at most (tap again for the rest).
  /// It only guides: nothing is filled in or saved.
  public func askGuide(_ group: PriceGroup) async { await askGuide(rows(group)) }
  /// The same for the common jobs offered for his trades.
  public func askStarterGuide() async { await askGuide(starterRows) }

  private func askGuide(_ rows: [GuideLogic.Row]) async {
    let ask = GuideLogic.toAsk(rows, has: shown)
    guard !ask.isEmpty else { return }
    clearNotice()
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
      // The app hears about every failure (an ended session); the sentence is the guide's own.
      _ = explain(error)
      show(Notice(ok: false, text: GuideLogic.failure(error, lang)))
      Haptic.error()
    }
  }

  /// One of the guide's amounts was tapped: it goes in the line's price box. Not saved until Guardar.
  public func useGuide(_ cents: Int, line id: String) {
    guard let i = lines.firstIndex(where: { $0.id == id }) else { return }
    lines[i].price = Money.fieldText(cents)
    clearNotice()
  }
  public func useGuide(_ cents: Int, starter: PriceStarter) {
    starterPrices[starter.key] = Money.fieldText(cents)
    clearNotice()
  }

  // MARK: Loading

  public func load() async {
    do {
      let fresh = try await service.myPrices()
      // A refresh never throws away what he hasn't saved yet.
      lines = PricesLogic.refreshed(lines, with: fresh.items) { _ in true }
      starters = fresh.starters
      phase = .ready
    } catch {
      let sentence = explain(error)
      // A failed refresh keeps the list; only a first load becomes the error page.
      if phase != .ready { phase = .failed(sentence) }
    }
  }

  public func retry() async {
    phase = .loading
    await load()
  }

  // MARK: Telling Loro

  /// Sends what he typed or dictated to be read into lines. Nothing is saved: they join the list
  /// marked as not saved, for him to check.
  public func read() async {
    let said = PricesLogic.trimmed(text)
    guard !said.isEmpty, !reading else { return }
    reading = true
    readError = nil
    defer { reading = false }
    do {
      let found = try await service.readMyPrices(said)
      guard found.contains(where: { !PricesLogic.trimmed($0.description).isEmpty }) else {
        readError = PricesLogic.readFailure(APIError(code: "not_understood", status: 422), w)
        Haptic.warning()
        return
      }
      adopt(found)
      text = ""
      Haptic.select()
    } catch {
      // The app hears about every failure (an ended session); the sentence may be this screen's own.
      let general = explain(error)
      readError = PricesLogic.readFailure(error, w) ?? general
      Haptic.error()
    }
  }

  /// Puts lines Loro read into the list, without doubling a job that's already there.
  public func adopt(_ read: [PriceDraft]) {
    lines = PricesLogic.merge(read, into: lines, starters: starters)
    clearNotice()
  }

  // MARK: Editing

  /// Opens a line for editing; closes the one that was open.
  public func edit(_ id: String) {
    closeEditor()
    editing = id
  }

  /// "Listo" on the open line. A line left completely empty goes away.
  public func closeEditor() {
    if let id = editing, let line = lines.first(where: { $0.id == id }), line.isNew, PricesLogic.isBlank(line) {
      lines.removeAll { $0.id == id }
    }
    editing = nil
  }

  /// "Agregar un precio": a new empty line, open to fill in.
  @discardableResult
  public func add() -> String {
    closeEditor()
    let line = PriceLine()
    lines.append(line)
    editing = line.id
    clearNotice()
    return line.id
  }

  /// True when removing this line throws something away on the server, so it's worth asking first.
  public func asksBeforeRemoving(_ id: String) -> Bool {
    lines.first { $0.id == id }?.saved != nil
  }

  /// Removes a line: a saved one from the server too; a new one just from the screen.
  public func remove(_ id: String) async {
    guard removing == nil, let line = lines.first(where: { $0.id == id }) else { return }
    if let saved = line.saved {
      removing = id
      defer { removing = nil }
      do {
        try await service.deleteMyPrice(saved.id)
      } catch {
        show(Notice(ok: false, text: explain(error)))
        Haptic.error()
        return
      }
    }
    lines.removeAll { $0.id == id }
    if editing == id { editing = nil }
    Haptic.select()
  }

  // MARK: Saving

  /// Sends every complete, unsaved line and takes the server's list as the truth. Incomplete
  /// lines stay on screen and say what they need.
  public func save() async {
    let sending = pending
    guard !saving, !sending.isEmpty else { return }
    saving = true
    clearNotice()
    defer { saving = false }
    do {
      let items = try await service.saveMyPrices(sending)
      // Complete lines went out; what stays is whatever couldn't be sent yet.
      lines = PricesLogic.refreshed(lines, with: items) { !PricesLogic.complete($0) }
      for s in starters where PricesLogic.cents(starterPrices[s.key] ?? "") != nil { starterPrices[s.key] = nil }
      if let id = editing, !lines.contains(where: { $0.id == id && PricesLogic.changed($0) }) { editing = nil }
      triedSave = lines.contains { PricesLogic.changed($0) }
      show(Notice(ok: true, text: w("Guardado", "Saved")))
      Haptic.success()
      scheduleClear()
    } catch {
      show(Notice(ok: false, text: explain(error)))
      Haptic.error()
    }
  }

  private func show(_ n: Notice) {
    noticeTask?.cancel()
    notice = n
  }
  private func clearNotice() {
    noticeTask?.cancel()
    notice = nil
  }
  private func scheduleClear() {
    let seconds = noticeSeconds
    noticeTask = Task { [weak self] in
      try? await Task.sleep(nanoseconds: UInt64(seconds * 1_000_000_000))
      guard !Task.isCancelled else { return }
      self?.notice = nil
    }
  }
}
