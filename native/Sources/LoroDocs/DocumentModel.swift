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

  /// What the send sheet is showing: the ways to send, the client's cell and email, or "later".
  public enum SendStep: Hashable, Sendable { case ways, contact, later }
  /// What goes ahead by itself once the client's contact is saved.
  public enum Pending: Hashable, Sendable {
    case send(DocsLogic.SendWay)
    case schedule
  }
  /// How saving the contact ended, for the screen: his own WhatsApp is a link only the screen can open.
  public enum ContactOutcome: Hashable, Sendable { case failed, done, openOwnWhatsApp }
  public struct FieldError: Hashable, Sendable {
    /// The field the sentence belongs under; nil when it is about both.
    public var field: ContactLogic.Field?
    public var text: String
    public init(field: ContactLogic.Field?, text: String) { self.field = field; self.text = text }
  }

  public var sendStep: SendStep = .ways
  /// Where "Volver" on the contact step leads; nil when the sheet opened on it.
  public private(set) var contactBack: SendStep?
  /// "Volver" on the "later" step leads to the ways (it was opened from them).
  public private(set) var laterBack = false
  public var canGoBack: Bool { sendStep == .contact ? contactBack != nil : sendStep == .later && laterBack }
  // The client's cell and email, asked for before a send.
  public var contactPhone = ""
  public var contactEmail = ""
  /// The field the chosen way can't go without; nil when either will do.
  public private(set) var contactNeed: ContactLogic.Field?
  public private(set) var pending: Pending?
  public private(set) var contactError: FieldError?
  public private(set) var savingContact = false
  // Sending later: the day (at its midnight), the time (minutes after midnight) and the way.
  public var laterDay = Date()
  public var laterMinutes = 8 * 60
  public var laterWay: DocsLogic.SendWay?
  public private(set) var scheduling = false
  public private(set) var cancelling = false
  /// The switch for Loro's follow-ups is waiting on the server.
  public private(set) var followBusy = false
  /// A sent document was just changed: ask whether it should go out again.
  public var askResend = false
  /// The phone's own calendar and time zone; pictures and checks pin it.
  public var calendar: Calendar = .current

  /// `detail` draws a known document at once (pictures, or the result of a save).
  public init(id: String, service: LoroService, lang: Lang = .es, detail: DocDetail? = nil, failed: String? = nil, showSend: Bool = false, askShared: Bool = false, askResend: Bool = false, notice: Notice? = nil, explain: ((Error) -> String)? = nil) {
    self.id = id
    self.service = service
    self.lang = lang
    self.detail = detail
    self.explainer = explain
    self.showSend = showSend
    self.askShared = askShared
    self.askResend = askResend
    self.notice = notice
    if let failed { phase = .failed(failed) } else { phase = detail == nil ? .loading : .ready }
  }

  private var w: Words { Words(lang) }
  private func explain(_ error: Error) -> String { explainer?(error) ?? w.error(error) }

  public var doc: Doc? { detail?.doc }
  public var working: Bool { busy != nil || sending != nil || savingContact || scheduling || cancelling || followBusy }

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

  /// "Enviar": the ways to send. A client with no cell and no email is asked for one first.
  public func openSend() {
    guard let doc else { return }
    notice = nil
    askResend = false
    contactBack = nil
    laterBack = false
    if ContactLogic.missing(doc.customer) {
      showSend = false
      askContact(need: nil, then: nil)
    } else {
      sendStep = .ways
    }
    showSend = true
  }

  /// The sheet went away (sent, scheduled, or pulled down): the next time starts fresh.
  public func sheetClosed() {
    sendStep = .ways
    pending = nil
    contactBack = nil
    laterBack = false
    contactError = nil
  }

  /// "Volver": from the contact step to where it was asked from, from "later" to the ways.
  public func goBack() {
    notice = nil
    contactError = nil
    pending = nil
    if sendStep == .contact, let back = contactBack {
      sendStep = back
    } else {
      sendStep = .ways
    }
    contactBack = nil
  }

  /// Sends by email, text or Loro's WhatsApp. True when it went out. A client with nothing for
  /// that way is asked for it first (also when it is the server that says so).
  @discardableResult
  public func send(_ way: DocsLogic.SendWay) async -> Bool {
    guard let channel = way.channel, !working, let doc else { return false }
    if !ContactLogic.has(ContactLogic.needs(way), doc.customer) {
      askContact(need: ContactLogic.needs(way), then: .send(way))
      return false
    }
    sending = way
    notice = nil
    defer { sending = nil }
    do {
      try await service.send(id, channel: channel)
      Haptic.success()
      showSend = false
      askResend = false
      notice = Notice(.ok, w(doc.kind == .invoice ? "Enviada" : "Enviado", "Sent"))
      await load()
      return true
    } catch {
      Haptic.error()
      let code = (error as? APIError)?.code ?? ""
      if code == "no_recipient" {
        // The server has nothing it can use for this way: ask, rather than leave an error.
        askAgain(for: way, then: .send(way))
        return false
      }
      let soft = ["setup", "demo"].contains(code)
      notice = Notice(soft ? .warn : .bad, DocsLogic.sendFailure(code: code, way: way, customerName: doc.customer.name, w) ?? explain(error))
      return false
    }
  }

  /// The server said it has no cell or email for this way although the page shows one: the
  /// question opens on what there is, saying it needs another look.
  private func askAgain(for way: DocsLogic.SendWay, then: Pending) {
    guard let doc else { return }
    let need = ContactLogic.needs(way)
    let had = ContactLogic.has(need, doc.customer)
    askContact(need: need, then: then)
    if had { contactError = FieldError(field: need, text: ContactLogic.sentence("recheck", w) ?? w.generic) }
  }

  // MARK: The client's cell and email

  /// Shows "¿A dónde se la mandamos?" with what the client already has. `then` goes ahead by
  /// itself once it is saved.
  public func askContact(need: ContactLogic.Field?, then: Pending?) {
    guard let doc else { return }
    if sendStep != .contact { contactBack = showSend ? sendStep : nil }
    contactPhone = doc.customer.phone.isEmpty ? "" : Phone.pretty(doc.customer.phone)
    contactEmail = doc.customer.email
    contactNeed = need
    pending = then
    contactError = nil
    notice = nil
    sendStep = .contact
    showSend = true
  }

  /// Typing again clears what was said about the last try.
  public func contactChanged() {
    if contactError != nil { contactError = nil }
  }

  /// Saves the cell and the email (only what changed), then goes ahead with what was asked for:
  /// the send, or the schedule. With nothing asked for, the ways to send show next.
  @discardableResult
  public func saveContact() async -> ContactOutcome {
    guard let doc, !working else { return .failed }
    if let p = ContactLogic.problem(phone: contactPhone, email: contactEmail, need: contactNeed) {
      Haptic.warning()
      contactError = FieldError(field: p.field, text: ContactLogic.sentence(p.code, w) ?? w.generic)
      return .failed
    }
    let change = ContactLogic.change(from: doc.customer, phone: contactPhone, email: contactEmail)
    contactError = nil
    notice = nil
    if !change.nothing {
      savingContact = true
      do {
        let saved = try await service.saveContact(id, phone: change.phone, email: change.email)
        // The page shows it at once; reading the document again brings what depends on it
        // (the link for his own WhatsApp).
        detail?.doc.customer = saved
        await load()
      } catch {
        savingContact = false
        Haptic.error()
        if let f = ContactLogic.failure(error, w) {
          contactError = FieldError(field: f.field, text: f.text)
        } else {
          contactError = FieldError(field: nil, text: explain(error))
        }
        return .failed
      }
      savingContact = false
    }
    let next = pending
    pending = nil
    switch next {
    case nil:
      Haptic.success()
      contactBack = nil
      sendStep = .ways
      return .done
    case .send(let way)?:
      contactBack = nil
      sendStep = .ways
      if way == .whatsappMine {
        return detail?.whatsappShare.isEmpty == false ? .openOwnWhatsApp : .done
      }
      // Still nothing for that way (the server kept another number): the ways show why.
      guard let now = self.doc, ContactLogic.has(ContactLogic.needs(way), now.customer) else { return .done }
      await send(way)
      return .done
    case .schedule?:
      contactBack = nil
      sendStep = .later
      await scheduleLater()
      return .done
    }
  }

  // MARK: Sending later

  /// The ways it can be sent later: the ones Loro sends himself that are connected.
  public var laterWays: [DocsLogic.SendOption] { LaterLogic.ways(sendOptions) }

  /// "Enviar más tarde" (and "Cambiar" on one already scheduled): opens the picker on the time
  /// already set, or on the usual one.
  public func openLater(now: Date = Date()) {
    guard let doc else { return }
    notice = nil
    askResend = false
    laterBack = showSend && sendStep == .ways
    contactBack = nil
    let first = LaterLogic.defaultChoice(now: now, calendar: calendar)
    laterDay = first.day
    laterMinutes = first.minutes
    if let iso = doc.scheduledSendAt, let at = Dates.instant(iso), LaterLogic.problem(at: at, now: now) == nil {
      laterDay = calendar.startOfDay(for: at)
      laterMinutes = LaterLogic.clamp(minutes: LaterLogic.minutes(of: at, calendar: calendar), day: laterDay, now: now, calendar: calendar)
    }
    laterWay = LaterLogic.defaultWay(laterWays, scheduled: doc.scheduledChannel)
    sendStep = .later
    showSend = true
  }

  /// Picks a day; a time that day no longer has moves to the nearest one it does.
  public func pickLaterDay(_ day: Date, now: Date = Date()) {
    laterDay = calendar.startOfDay(for: day)
    laterMinutes = LaterLogic.clamp(minutes: laterMinutes, day: laterDay, now: now, calendar: calendar)
  }

  public func pickLaterTime(_ minutes: Int, now: Date = Date()) {
    laterMinutes = LaterLogic.clamp(minutes: minutes, day: laterDay, now: now, calendar: calendar)
  }

  public func stepLaterTime(_ steps: Int, now: Date = Date()) {
    laterMinutes = LaterLogic.stepped(laterMinutes, by: steps, day: laterDay, now: now, calendar: calendar)
  }

  /// The moment picked.
  public var laterAt: Date { LaterLogic.instant(day: laterDay, minutes: laterMinutes, calendar: calendar) }

  /// Schedules the send. A client with nothing for the chosen way is asked for it first, and the
  /// schedule goes ahead once that is saved. True when it was scheduled.
  @discardableResult
  public func scheduleLater(now: Date = Date()) async -> Bool {
    guard let doc, !working, let way = laterWay, let channel = way.channel else { return false }
    let at = laterAt
    if LaterLogic.problem(at: at, now: now) != nil {
      Haptic.warning()
      notice = Notice(.warn, LaterLogic.failure(APIError(code: "bad_time", status: 400), w) ?? w.generic)
      return false
    }
    if !ContactLogic.has(ContactLogic.needs(way), doc.customer) {
      askContact(need: ContactLogic.needs(way), then: .schedule)
      return false
    }
    scheduling = true
    notice = nil
    defer { scheduling = false }
    do {
      let set = try await service.schedule(id, at: at, channel: channel)
      Haptic.success()
      showSend = false
      sendStep = .ways
      // What the server kept, when it says; what was asked for otherwise.
      let kept = Dates.instant(set.scheduledSendAt) ?? at
      notice = Notice(.ok, LaterLogic.done(at: kept, channel: set.scheduledChannel.isEmpty ? channel : set.scheduledChannel, now: now, lang: lang, calendar: calendar))
      await load()
      return true
    } catch {
      Haptic.error()
      let code = (error as? APIError)?.code ?? ""
      if code == "no_recipient" {
        askAgain(for: way, then: .schedule)
        return false
      }
      let soft = ["setup", "demo", "bad_time", "no_consent"].contains(code) || NotYet.applies(error)
      notice = Notice(soft ? .warn : .bad, LaterLogic.failure(error, w) ?? explain(error))
      return false
    }
  }

  /// "Cancelar" on a scheduled send: it stays as it was, and nothing goes out by itself.
  public func cancelSchedule() async {
    guard let doc, !working else { return }
    cancelling = true
    notice = nil
    defer { cancelling = false }
    do {
      try await service.cancelSchedule(id)
      Haptic.success()
      detail?.doc.scheduledSendAt = nil
      detail?.doc.scheduledChannel = nil
      notice = Notice(.ok, LaterLogic.cancelled(kind: doc.kind, w))
      await load()
    } catch {
      Haptic.error()
      notice = Notice(NotYet.applies(error) ? .warn : .bad, LaterLogic.failure(error, w) ?? explain(error))
    }
  }

  // MARK: Loro's follow-ups

  /// Switches Loro's automatic follow-ups on or off for this document. The switch moves at once
  /// and goes back if the server says no.
  public func setFollowUps(_ on: Bool) async {
    guard !working, let before = detail?.followUps, before.on != on else { return }
    followBusy = true
    notice = nil
    defer { followBusy = false }
    detail?.followUps = FollowUps(on: on, sent: before.sent, next: on ? before.next : nil)
    do {
      let now = try await service.setFollowUps(id, on: on)
      Haptic.success()
      detail?.followUps?.on = now
      await load()
    } catch {
      Haptic.error()
      detail?.followUps = before
      notice = Notice(NotYet.applies(error) ? .warn : .bad, FollowUpLogic.failure(error, w) ?? explain(error))
    }
  }

  // MARK: After an edit

  /// The document was changed in the editor. One that had already gone out asks whether to send
  /// it again; a draft just says it is saved.
  public func edited(wasSent: Bool) async {
    await load()
    guard let doc else { return }
    if wasSent && doc.status == .sent {
      notice = nil
      askResend = true
    } else {
      notice = Notice(.ok, EditLogic.saved(kind: doc.kind, w))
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
