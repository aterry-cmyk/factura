import Foundation
import LoroKit
import Observation

// What the Facturas tab knows: which side is showing, the filter, the search, the numbers at the
// top and the rows loaded so far. It asks the server one page at a time.

@MainActor
@Observable
public final class DocumentsModel {
  public enum Phase: Hashable {
    /// First load: nothing to show yet.
    case loading
    case ready
    /// The first load failed; the sentence to show.
    case failed(String)
  }

  public let service: LoroService
  public var lang: Lang
  /// Turns a failed call into a sentence. Pass `app.handle` so an ended session signs the app out.
  private let explainer: ((Error) -> String)?
  func explain(_ error: Error) -> String { explainer?(error) ?? Words(lang).error(error) }

  public private(set) var kind: DocKind
  /// The chosen filter chip: all, draft, sent, overdue, paid, void, accepted.
  public private(set) var filter: String
  /// What is typed in the search box. Searching waits until typing pauses.
  public var query: String {
    didSet {
      guard query != oldValue else { return }
      searchChanged()
    }
  }

  public private(set) var phase: Phase
  public private(set) var totals: DocList.Totals
  public private(set) var rows: [DocRow]
  /// How many documents match in all, of which `rows` are loaded.
  public private(set) var total: Int
  public private(set) var page: Int
  /// A new set of rows is on its way (the side, filter or search changed).
  public private(set) var reloading = false
  public private(set) var loadingMore = false
  /// A later page failed; shown under the list with a way to try again.
  public private(set) var moreError: String?

  /// How long typing must pause before a search goes out.
  public var searchDelay: Double = 0.35
  private var searchTask: Task<Void, Never>?
  /// Each load gets a number, so a slow answer to an old question can't overwrite a newer one.
  private var generation = 0

  /// `preloaded` draws a known state at once (pictures, or a list kept from before); without it
  /// the screen shows its loading shape until `load()` answers.
  public init(service: LoroService, lang: Lang = .es, kind: DocKind = .invoice, filter: String = "all", query: String = "", preloaded: DocList? = nil, failed: String? = nil, explain: ((Error) -> String)? = nil) {
    self.service = service
    self.lang = lang
    self.kind = kind
    self.filter = DocsLogic.filter(filter, validFor: kind)
    self.query = query
    self.explainer = explain
    let all = preloaded?.docs ?? []
    let mine = all.filter { $0.kind == kind }
    self.totals = preloaded?.totals ?? .init()
    self.rows = mine
    // A preloaded list may hold both sides; then only this side's rows count.
    self.total = mine.count == all.count ? max(preloaded?.total ?? 0, mine.count) : mine.count
    self.page = preloaded?.page ?? 1
    if let failed { phase = .failed(failed) } else { phase = preloaded == nil ? .loading : .ready }
  }

  public var hasMore: Bool { rows.count < total }
  public var searching: Bool { !query.trimmingCharacters(in: .whitespaces).isEmpty }
  /// A filter or a search is narrowing the list.
  public var filtered: Bool { filter != "all" || searching }
  /// Nothing has ever been made on this account, as far as the numbers say.
  public var accountEmpty: Bool {
    totals.owed.count == 0 && totals.collected.count == 0 && totals.drafts == 0 && totals.estimatesOpen.count == 0 && totals.estimatesAccepted.count == 0 && totals.overdue.count == 0
  }

  // MARK: Asking the server

  /// The first load, or a quiet refresh when the list is already showing.
  public func load() async {
    await fetchFirstPage(quiet: phase == .ready)
  }

  /// Pull to refresh.
  public func refresh() async {
    await fetchFirstPage(quiet: true)
  }

  public func retry() async {
    phase = .loading
    await fetchFirstPage(quiet: false)
  }

  public func setKind(_ next: DocKind) {
    guard next != kind else { return }
    kind = next
    filter = DocsLogic.filter(filter, validFor: next)
    restart()
  }

  public func setFilter(_ key: String) {
    let next = DocsLogic.filter(key, validFor: kind)
    guard next != filter else { return }
    filter = next
    restart()
  }

  /// Rows are about to be replaced: show that, then ask.
  private func restart() {
    searchTask?.cancel()
    reloading = true
    Task { await fetchFirstPage(quiet: true) }
  }

  private func searchChanged() {
    searchTask?.cancel()
    reloading = true
    let delay = searchDelay
    searchTask = Task { [weak self] in
      try? await Task.sleep(nanoseconds: UInt64(delay * 1_000_000_000))
      guard !Task.isCancelled else { return }
      await self?.fetchFirstPage(quiet: true)
    }
  }

  private func fetchFirstPage(quiet: Bool) async {
    generation += 1
    let mine = generation
    moreError = nil
    do {
      let list = try await service.documents(kind: kind, status: filter, q: query.trimmingCharacters(in: .whitespaces), page: 1)
      guard mine == generation else { return }
      totals = list.totals
      rows = list.docs
      total = max(list.total, list.docs.count)
      page = 1
      phase = .ready
      reloading = false
    } catch {
      guard mine == generation else { return }
      reloading = false
      let sentence = explain(error)
      // A refresh that fails keeps what is on screen; only a first load turns into the error page.
      if quiet && phase == .ready { moreError = sentence } else { phase = .failed(sentence) }
    }
  }

  /// The next page, when the list is scrolled to its end.
  public func loadMore() async {
    guard phase == .ready, hasMore, !loadingMore, !reloading else { return }
    loadingMore = true
    moreError = nil
    let mine = generation
    defer { loadingMore = false }
    do {
      let list = try await service.documents(kind: kind, status: filter, q: query.trimmingCharacters(in: .whitespaces), page: page + 1)
      guard mine == generation else { return }
      let known = Set(rows.map(\.id))
      let fresh = list.docs.filter { !known.contains($0.id) }
      rows.append(contentsOf: fresh)
      page += 1
      // An empty page means the end, whatever the count said.
      total = fresh.isEmpty ? rows.count : max(list.total, rows.count)
    } catch {
      guard mine == generation else { return }
      moreError = explain(error)
    }
  }
}
