import Foundation
import LoroKit
import Observation

// A conversation with Loro in text. Nothing is kept on the server: the app holds the turns (per
// page being asked about) and sends the last twenty with every question.

@MainActor
@Observable
public final class ChatModel {
  public let service: LoroService
  public var lang: Lang
  /// The page Loro is being asked about, as the web names it: "/", "/documents", "/documents/<id>"…
  public private(set) var path: String
  /// Each page keeps its own conversation while the app is open.
  private var memory: [String: [ChatTurn]]
  private var suggestionsByPath: [String: [String]]

  /// What is being typed. Never longer than Loro reads (2,000 characters).
  public var draft: String = "" {
    didSet { if draft.count > DocsLogic.chatLimit { draft = String(draft.prefix(DocsLogic.chatLimit)) } }
  }
  /// A question is with Loro.
  public private(set) var busy: Bool
  /// Why the last question didn't get an answer.
  public private(set) var error: String?

  /// The answer being shown word by word, and how many words are out so far.
  public private(set) var revealing: UUID?
  public private(set) var revealedWords = 0
  /// Show answers all at once (Reduce Motion).
  public var instant = false
  /// How fast an answer appears.
  public var wordsPerSecond: Double = 25

  private let explainer: ((Error) -> String)?
  static let kept = 40
  static let sent = 20

  /// `turns`, `suggestions` and `answering` draw a known state at once (pictures).
  public init(service: LoroService, path: String = "/", lang: Lang = .es, turns: [ChatTurn] = [], suggestions: [String] = [], answering: Bool = false, draft: String = "", error: String? = nil, explain: ((Error) -> String)? = nil) {
    self.service = service
    self.path = path
    self.lang = lang
    self.memory = turns.isEmpty ? [:] : [path: turns]
    self.suggestionsByPath = suggestions.isEmpty ? [:] : [path: suggestions]
    self.busy = answering
    self.draft = String(draft.prefix(DocsLogic.chatLimit))
    self.error = error
    self.explainer = explain
  }

  public var turns: [ChatTurn] { memory[path] ?? [] }
  public var suggestions: [String] { suggestionsByPath[path] ?? [] }
  public var canSend: Bool { !busy && DocsLogic.question(draft) != nil }
  private var w: Words { Words(lang) }

  /// What to show for a turn: all of it, or the words out so far while it is being revealed.
  public func text(for turn: ChatTurn) -> String {
    turn.id == revealing ? DocsLogic.words(of: turn.text, upTo: revealedWords) : turn.text
  }

  /// Ask about another page: its own conversation and suggestions come back.
  public func use(path next: String) async {
    guard next != path else { return }
    path = next
    error = nil
    await loadSuggestions()
  }

  /// The questions Loro offers for this page. Quietly none when they can't be fetched.
  public func loadSuggestions() async {
    guard suggestionsByPath[path] == nil else { return }
    let asked = path
    if let found = try? await service.chatSuggestions(path: asked) { suggestionsByPath[asked] = found }
  }

  /// Sends what is typed, or the suggestion that was tapped.
  public func send(_ message: String? = nil) async {
    guard !busy, let question = DocsLogic.question(message ?? draft) else { return }
    let asked = path
    let before = memory[asked] ?? []
    let mine = ChatTurn(role: "user", text: question)
    if message == nil { draft = "" }
    error = nil
    remember(before + [mine], for: asked)
    busy = true
    do {
      let reply = try await service.chat(path: asked, messages: Array((before + [mine]).suffix(Self.sent)))
      let answer = ChatTurn(role: "assistant", text: reply)
      busy = false
      remember(before + [mine, answer], for: asked)
      await reveal(answer)
    } catch let failure {
      busy = false
      // As on the web: the question goes back into the box, and the reason shows above it.
      remember(before, for: asked)
      if draft.isEmpty { draft = question }
      if let e = failure as? APIError, e.signedOut { _ = explainer?(failure) }
      error = DocsLogic.chatError(failure, w)
      Haptic.error()
    }
  }

  /// Forget this page's conversation.
  public func clear() {
    guard !busy else { return }
    memory[path] = nil
    revealing = nil
    error = nil
  }

  private func remember(_ turns: [ChatTurn], for path: String) {
    memory[path] = Array(turns.suffix(Self.kept))
  }

  /// Shows an answer a word at a time. The server sends answers whole today; when it streams, the
  /// words will arrive here as they come and this is the only place that changes.
  private func reveal(_ turn: ChatTurn) async {
    let total = DocsLogic.wordCount(turn.text)
    guard !instant, total > 1, wordsPerSecond > 0 else { return }
    revealing = turn.id
    revealedWords = 1
    let pause = UInt64(1_000_000_000 / wordsPerSecond)
    while revealedWords < total, revealing == turn.id {
      try? await Task.sleep(nanoseconds: pause)
      revealedWords += 1
    }
    if revealing == turn.id { revealing = nil }
  }
}
