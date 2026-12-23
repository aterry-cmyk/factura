import Foundation
import LoroKit
import Observation

// One document's page: the document, what was just done to it, and what is in flight.
// Every action asks the server, says in words how it went, and reads the document again.

@MainActor
@Observable
public final class DocumentModel {
  public enum Phase: Hashable {
    case loading
    case ready
    case failed(String)
  }

  public struct Notice: Hashable, Sendable {
    public enum Kind: Hashable, Sendable { case ok, warn, bad }
    public var kind: Kind
    public var text: String
    public init(_ kind: Kind, _ text: String) { self.kind = kind; self.text = text }
  }

  public let id: String
  public let service: LoroService
  public var lang: Lang
  private let explainer: ((Error) -> String)?

  public private(set) var phase: Phase
  public private(set) var detail: DocDetail?
  /// The action waiting on the server, if any. Everything else is disabled meanwhile.
  public private(set) var busy: DocsLogic.Action?
  /// The way of sending that is in flight.
  public private(set) var sending: DocsLogic.SendWay?
  /// What just happened, in words.
  public var notice: Notice?
  /// The ways to send are showing.
  public var showSend = false
  /// His own WhatsApp was opened for a draft: ask whether it went out.
  public var askShared = false
  /// The PDF, saved to a temporary file and ready to show.
  public var pdfFile: URL?

  /// `detail` draws a known document at once (pictures, or the result of a save).
  public init(id: String, service: LoroService, lang: Lang = .es, detail: DocDetail? = nil, failed: String? = nil, showSend: Bool = false, askShared: Bool = false, notice: Notice? = nil, explain: ((Error) -> String)? = nil) {
    self.id = id
    self.service = service
    self.lang = lang
    self.detail = detail
    self.explainer = explain
    self.showSend = showSend
    self.askShared = askShared
    self.notice = notice
    if let failed { phase = .failed(failed) } else { phase = detail == nil ? .loading : .ready }
  }

  private var w: Words { Words(lang) }
  private func explain(_ error: Error) -> String { explainer?(error) ?? w.error(error) }

  public var doc: Doc? { detail?.doc }
  public var working: Bool { busy != nil || sending != nil }

  public var plan: DocsLogic.ActionPlan {
    guard let doc else { return .init(primary: nil, strong: nil, quiet: [], danger: nil) }
    return DocsLogic.actions(kind: doc.kind, status: doc.status)
  }

  public var sendOptions: [DocsLogic.SendOption] {
    guard let d = detail else { return [] }
    return DocsLogic.sendOptions(customer: d.doc.customer, emailReady: d.emailReady, smsReady: d.smsReady, whatsappLoro: d.whatsappLoro, whatsappShare: d.whatsappShare, w)
  }

  // MARK: Reading

  public func load() async {
    do {
      detail = try await service.document(id)
      phase = .ready
    } catch {
      // A failed re-read keeps the document on screen; only a first load becomes the error page.
      if detail == nil { phase = .failed(explain(error)) }
    }
  }

  public func retry() async {
    phase = .loading
    await load()
  }

  // MARK: Doing

  /// Sends by email, text or Loro's WhatsApp. True when it went out.
  @discardableResult
  public func send(_ way: DocsLogic.SendWay) async -> Bool {
    guard let channel = way.channel, !working, let doc else { return false }
    sending = way
    notice = nil
    defer { sending = nil }
    do {
      try await service.send(id, channel: channel)
      Haptic.success()
      showSend = false
      notice = Notice(.ok, w(doc.kind == .invoice ? "Enviada" : "Enviado", "Sent"))
      await load()
      return true
    } catch {
      Haptic.error()
      let code = (error as? APIError)?.code ?? ""
      let soft = ["setup", "no_recipient", "demo"].contains(code)
      notice = Notice(soft ? .warn : .bad, DocsLogic.sendFailure(code: code, way: way, customerName: doc.customer.name, w) ?? explain(error))
      return false
    }
  }

  /// His own WhatsApp was opened with the message written. A draft isn't "sent" until he says so.
  public func openedOwnWhatsApp() {
    showSend = false
    if doc?.status == .draft { askShared = true }
  }

  /// "Sí, ya se la mandé": the draft becomes sent, recorded as shared from his own WhatsApp.
  public func confirmShared() async {
    await setStatus(.sent, via: "whatsapp", as: .send, done: w(doc?.kind == .estimate ? "Marcado como enviado" : "Marcada como enviada", "Marked as sent"))
    if phase == .ready, doc?.status != .draft { askShared = false }
  }

  /// A plain status change: paid, unpaid, accepted, void.
  public func perform(_ action: DocsLogic.Action) async {
    guard let status = action.status, let doc else { return }
    let f = doc.kind == .invoice
    let done: String
    switch action {
    case .markPaid: done = w("Marcada pagada", "Marked paid")
    case .markUnpaid: done = w("Marcada no pagada", "Marked unpaid")
    case .markAccepted: done = w("Marcado aceptado", "Marked accepted")
    case .void: done = w(f ? "Anulada" : "Anulado", "Voided")
    default: done = ""
    }
    await setStatus(status, via: nil, as: action, done: done)
  }

  private func setStatus(_ status: DocStatus, via: String?, as action: DocsLogic.Action, done: String) async {
    guard !working else { return }
    busy = action
    notice = nil
    defer { busy = nil }
    do {
      try await service.setStatus(id, status: status, via: via)
      Haptic.success()
      notice = Notice(.ok, done)
      await load()
    } catch {
      Haptic.error()
      notice = Notice(.bad, explain(error))
    }
  }

  /// Estimate → a new draft invoice. Returns the new invoice's id.
  public func convert() async -> String? {
    guard !working else { return nil }
    busy = .convert
    notice = nil
    defer { busy = nil }
    do {
      let newId = try await service.convert(id)
      Haptic.success()
      await load()
      return newId
    } catch {
      Haptic.error()
      notice = Notice(.bad, explain(error))
      return nil
    }
  }

  /// The client's link, ready to hand out. A draft has no client page, so sharing its link is what
  /// sends it out: the draft becomes "sent" first (as on the web). Nil when that failed.
  public func linkToShare() async -> String? {
    guard let d = detail, !working else { return nil }
    guard d.doc.status == .draft else { return d.publicUrl }
    busy = .copyLink
    notice = nil
    defer { busy = nil }
    do {
      try await service.setStatus(id, status: .sent, via: nil)
      await load()
      return d.publicUrl
    } catch {
      Haptic.error()
      notice = Notice(.bad, explain(error))
      return nil
    }
  }

  public func linkCopied() {
    Haptic.success()
    notice = Notice(.ok, w("Enlace copiado", "Link copied"))
  }

  /// Gets the PDF and saves it as "<number>.pdf" in the temporary folder, ready to show and share.
  public func downloadPdf() async {
    guard let doc, !working else { return }
    busy = .pdf
    notice = nil
    defer { busy = nil }
    do {
      let data = try await service.pdf(id)
      guard !data.isEmpty else { throw APIError(code: "bad_reply") }
      let name = doc.number.isEmpty ? "documento" : doc.number.replacingOccurrences(of: "/", with: "-")
      let file = FileManager.default.temporaryDirectory.appendingPathComponent("\(name).pdf")
      try data.write(to: file, options: .atomic)
      pdfFile = file
    } catch {
      Haptic.error()
      notice = Notice(.bad, error is APIError ? explain(error) : w.generic)
    }
  }
}
