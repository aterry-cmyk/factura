import Foundation
import LoroKit
import Observation

// What the "Soporte" screen knows: the message he is writing, whether it is on its way, and the
// messages he has sent before with the team's answers. Writing never waits on the list: he can
// send while it loads, or when it failed to.

@MainActor
@Observable
public final class SupportModel {
  public enum Phase: Hashable {
    /// First load: no list to show yet.
    case loading
    case ready
    /// The first load failed; the sentence to show where the list would be.
    case failed(String)
  }

  /// A sentence above the main button: received, or why it couldn't be sent.
  public struct Notice: Hashable, Sendable {
    public var ok: Bool
    public var text: String
    public init(ok: Bool, text: String) { self.ok = ok; self.text = text }
  }

  public let service: LoroService
  public var lang: Lang
  /// What the app says about itself with each message.
  public let client: SupportClient
  /// Turns a failed call into a sentence. Pass `app.handle` so an ended session signs the app out.
  private let explainer: ((Error) -> String)?
  private func explain(_ error: Error) -> String { explainer?(error) ?? Words(lang).error(error) }

  public private(set) var phase: Phase
  /// His messages, newest first.
  public private(set) var tickets: [SupportTicket]
  public var topic: SupportTopic
  /// What he is writing. Changing it clears what was said about the last try.
  public var text: String {
    didSet {
      guard text != oldValue else { return }
      boxError = nil
      notice = nil
    }
  }
  public private(set) var sending: Bool
  /// The list is being asked for again while the old one stays on screen.
  public private(set) var refreshing = false
  /// What's wrong with the message itself: shown under the box.
  public private(set) var boxError: String?
  public private(set) var notice: Notice?
  /// "Now", for the dates and for the ticket shown right after sending. Fixed in pictures and checks.
  public var now: () -> Date

  /// `preloaded` draws a known list at once (pictures, or one kept from before); without it the
  /// list shows its loading shape until `load()` answers. `failed` opens with the list's error.
  public init(
    service: LoroService, lang: Lang = .es, client: SupportClient = .current, preloaded: [SupportTicket]? = nil, failed: String? = nil,
    topic: SupportTopic = .problem, text: String = "", sending: Bool = false, boxError: String? = nil, notice: Notice? = nil,
    now: @escaping () -> Date = { Date() }, explain: ((Error) -> String)? = nil
  ) {
    self.service = service
    self.lang = lang
    self.client = client
    self.explainer = explain
    self.tickets = preloaded ?? []
    self.topic = topic
    self.text = text
    self.sending = sending
    self.boxError = boxError
    self.notice = notice
    self.now = now
    if let failed { phase = .failed(failed) } else { phase = preloaded == nil ? .loading : .ready }
  }

  private var w: Words { Words(lang) }

  // MARK: What the screen shows

  /// Enviar is live as soon as something is written; whether it is enough is said on pressing it.
  public var canSend: Bool { !sending && SupportLogic.hasText(text) }
  /// "1,850 de 2,000" near the limit.
  public var counter: String? { SupportLogic.counter(text, w) }
  public var overLimit: Bool { SupportLogic.overLimit(text) }
  /// What would go to the server right now.
  public var body: SupportBody { SupportLogic.body(text: text, topic: topic, client: client) }

  /// How Loro looks beside the question: it follows what just happened.
  public var mood: LoroMood {
    if sending { return .thinking }
    if boxError != nil || notice?.ok == false { return .sorry }
    if notice?.ok == true { return .celebrating }
    return .attentive
  }

  // MARK: The list

  public func load() async { await fetch() }

  /// Asks for the list. Nil when it came; otherwise the sentence for why it didn't.
  @discardableResult
  private func fetch() async -> String? {
    do {
      tickets = try await service.supportTickets()
      phase = .ready
      return nil
    } catch {
      // The app hears about every failure (an ended session); the sentence may be this screen's own.
      let general = explain(error)
      let sentence = SupportLogic.failure(error, w)?.text ?? general
      // A failed refresh keeps the list; only a first load shows the error in its place.
      if phase != .ready { phase = .failed(sentence) }
      return sentence
    }
  }

  public func retry() async {
    phase = .loading
    await load()
  }

  /// The refresh button, or pulling down: the list stays while the new one is on its way, and he
  /// is told when it couldn't be brought (otherwise an old list would pass for the latest).
  public func refresh() async {
    guard !refreshing else { return }
    if phase != .ready { return await retry() }
    refreshing = true
    defer { refreshing = false }
    if let sentence = await fetch() {
      notice = Notice(ok: false, text: sentence)
    } else if notice?.ok == false {
      notice = nil
    }
  }

  // MARK: Sending

  /// Sends the message. True when the server took it: the box empties and the ticket is on top.
  @discardableResult
  public func send() async -> Bool {
    guard !sending else { return false }
    // The same rules as the server, so a short or long message never costs a round trip.
    if let code = SupportLogic.problem(text) {
      boxError = SupportLogic.failure(APIError(code: code, status: 400), w)?.text
      notice = nil
      Haptic.warning()
      return false
    }
    let sendingBody = body
    sending = true
    boxError = nil
    notice = nil
    defer { sending = false }
    do {
      let sent = try await service.sendSupport(sendingBody)
      tickets = SupportLogic.adding(SupportLogic.ticket(sent, body: sendingBody, now: now()), to: tickets)
      // He can see it in the list even if the list itself never loaded.
      phase = .ready
      text = ""
      notice = Notice(ok: true, text: SupportLogic.received(w))
      Haptic.success()
      return true
    } catch {
      // The app hears about every failure (an ended session); the sentence may be this screen's own.
      let general = explain(error)
      if let own = SupportLogic.failure(error, w) {
        if own.underBox { boxError = own.text } else { notice = Notice(ok: false, text: own.text) }
      } else {
        notice = Notice(ok: false, text: general)
      }
      Haptic.error()
      return false
    }
  }
}
