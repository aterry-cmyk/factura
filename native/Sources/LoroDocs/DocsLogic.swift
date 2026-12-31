import Foundation
import LoroKit

// The rules behind the documents screens, as plain functions: what a status is called, which
// buttons a document gets, what the "seen" line says. No views here, so every rule can be checked
// (Sources/LoroChecks/DocsChecks.swift). Wording comes from the web app (lib/i18n.ts, DocActions.tsx).

public enum DocsLogic {

  // MARK: Status

  /// "Enviada" for an invoice, "Enviado" for an estimate; "Vencida" when an invoice is past due.
  public static func statusLabel(kind: DocKind, status: DocStatus, overdue: Bool = false, _ w: Words) -> String {
    let f = kind == .invoice
    if overdue && isOpenInvoice(kind: kind, status: status) { return w("Vencida", "Overdue") }
    switch status {
    case .draft: return w("Borrador", "Draft")
    case .sent: return w(f ? "Enviada" : "Enviado", "Sent")
    case .paid: return w(f ? "Pagada" : "Pagado", "Paid")
    case .void: return w(f ? "Anulada" : "Anulado", "Void")
    case .accepted: return w(f ? "Aceptada" : "Aceptado", "Accepted")
    }
  }

  /// Overdue is bad, sent is waiting, paid and accepted are good, drafts and void are neutral.
  public static func statusTone(kind: DocKind, status: DocStatus, overdue: Bool = false) -> StatusPill.Tone {
    if overdue && isOpenInvoice(kind: kind, status: status) { return .bad }
    switch status {
    case .draft, .void: return .neutral
    case .sent: return .wait
    case .paid, .accepted: return .good
    }
  }

  static func isOpenInvoice(kind: DocKind, status: DocStatus) -> Bool { kind == .invoice && status == .sent }

  /// A sent invoice whose due date has passed (`isOverdue` in lib/doc-list.ts). Dates are "YYYY-MM-DD".
  public static func isOverdue(kind: DocKind, status: DocStatus, dueDate: String, today: String) -> Bool {
    isOpenInvoice(kind: kind, status: status) && String(dueDate.prefix(10)) < today
  }

  /// Today as the server counts it: the UTC day.
  public static func todayIso(_ now: Date = Date()) -> String {
    let f = DateFormatter()
    f.locale = Locale(identifier: "en_US_POSIX")
    f.timeZone = TimeZone(identifier: "UTC")
    f.dateFormat = "yyyy-MM-dd"
    return f.string(from: now)
  }

  // MARK: Filters

  public struct Filter: Hashable, Identifiable, Sendable {
    /// What the server calls it: all, draft, sent, overdue, paid, void, accepted.
    public let key: String
    public let label: String
    public var id: String { key }
  }

  /// The chips over the list. Invoices and estimates have different ones, each in its own gender.
  public static func filters(kind: DocKind, _ w: Words) -> [Filter] {
    switch kind {
    case .invoice:
      return [
        Filter(key: "all", label: w("Todas", "All")),
        Filter(key: "draft", label: w("Borradores", "Drafts")),
        Filter(key: "sent", label: w("Enviadas", "Sent")),
        Filter(key: "overdue", label: w("Vencidas", "Overdue")),
        Filter(key: "paid", label: w("Pagadas", "Paid")),
        Filter(key: "void", label: w("Anuladas", "Void")),
      ]
    case .estimate:
      return [
        Filter(key: "all", label: w("Todos", "All")),
        Filter(key: "draft", label: w("Borradores", "Drafts")),
        Filter(key: "sent", label: w("Enviados", "Sent")),
        Filter(key: "accepted", label: w("Aceptados", "Accepted")),
        Filter(key: "void", label: w("Anulados", "Void")),
      ]
    }
  }

  /// A filter that exists on one side but not the other falls back to "all" when the side changes.
  public static func filter(_ key: String, validFor kind: DocKind) -> String {
    filters(kind: kind, Words(.es)).contains { $0.key == key } ? key : "all"
  }

  // MARK: What can be done with a document

  /// The status changes the server accepts (`ALLOWED` in lib/doc-list.ts).
  public static func allowedMoves(kind: DocKind, from status: DocStatus) -> [DocStatus] {
    switch (status, kind) {
    case (.draft, .invoice): [.sent, .paid, .void]
    case (.draft, .estimate): [.sent, .accepted, .void]
    case (.sent, .invoice): [.paid, .void]
    case (.sent, .estimate): [.accepted, .void]
    case (.paid, .invoice): [.sent]
    case (.accepted, .estimate): [.sent, .void]
    default: []
    }
  }

  public static func canMove(kind: DocKind, from status: DocStatus, to next: DocStatus) -> Bool {
    allowedMoves(kind: kind, from: status).contains(next)
  }

  public enum Action: String, Hashable, Sendable, CaseIterable {
    /// Opens the ways to send.
    case send
    /// The same, for a document that already went out.
    case resend
    case markPaid, markUnpaid, markAccepted
    /// Estimate → a new draft invoice.
    case convert
    case edit
    case shareLink, copyLink, viewAsClient, pdf
    case void

    /// The status this action asks the server for, when it is a plain status change.
    public var status: DocStatus? {
      switch self {
      case .markPaid: .paid
      case .markUnpaid: .sent
      case .markAccepted: .accepted
      case .void: .void
      default: nil
      }
    }
  }

  /// A document's buttons, in order of weight: one main next step, at most one strong second, the
  /// quiet rest, and the way to cancel it.
  public struct ActionPlan: Equatable, Sendable {
    public var primary: Action?
    public var strong: Action?
    public var quiet: [Action]
    public var danger: Action?
    public var all: [Action] { [primary, strong].compactMap { $0 } + quiet + [danger].compactMap { $0 } }
  }

  public static func actions(kind: DocKind, status: DocStatus) -> ActionPlan {
    // A draft has no client page yet: copying the link is what sends it out (as on the web).
    let out: [Action] = [.resend, .shareLink, .copyLink, .viewAsClient, .pdf]
    // Editing stays open until the document is paid, accepted or void (EditLogic.canEdit).
    switch (status, kind) {
    case (.draft, .invoice):
      return ActionPlan(primary: .send, strong: nil, quiet: [.edit, .copyLink, .pdf, .markPaid], danger: .void)
    case (.draft, .estimate):
      return ActionPlan(primary: .send, strong: nil, quiet: [.edit, .copyLink, .pdf, .markAccepted, .convert], danger: .void)
    case (.sent, .invoice):
      return ActionPlan(primary: .markPaid, strong: nil, quiet: [.edit] + out, danger: .void)
    case (.sent, .estimate):
      return ActionPlan(primary: .markAccepted, strong: .convert, quiet: [.edit] + out, danger: .void)
    case (.paid, _):
      return ActionPlan(primary: nil, strong: nil, quiet: [.shareLink, .copyLink, .viewAsClient, .pdf] + (kind == .invoice ? [.markUnpaid] : []), danger: nil)
    case (.accepted, .estimate):
      return ActionPlan(primary: .convert, strong: nil, quiet: out, danger: .void)
    case (.accepted, .invoice):
      return ActionPlan(primary: nil, strong: nil, quiet: [.shareLink, .copyLink, .viewAsClient, .pdf], danger: nil)
    case (.void, _):
      return ActionPlan(primary: nil, strong: nil, quiet: [.pdf], danger: nil)
    }
  }

  public static func title(_ action: Action, kind: DocKind, _ w: Words) -> String {
    let f = kind == .invoice
    switch action {
    case .send: return w("Enviar", "Send")
    case .resend: return w("Enviar otra vez", "Send again")
    case .markPaid: return w("Marcar pagada", "Mark paid")
    case .markUnpaid: return w("Marcar no pagada", "Mark unpaid")
    case .markAccepted: return w("Marcar aceptado", "Mark accepted")
    case .convert: return w("Convertir en factura", "Turn into invoice")
    case .edit: return w("Editar", "Edit")
    case .shareLink: return w("Compartir enlace", "Share link")
    case .copyLink: return w("Copiar enlace", "Copy link")
    case .viewAsClient: return w("Ver como \(f ? "la" : "lo") ve tu cliente", "See it as your client does")
    case .pdf: return w("Descargar PDF", "Download PDF")
    case .void: return w("Anular", "Void")
    }
  }

  // MARK: Sending

  public enum SendWay: String, Hashable, Sendable, CaseIterable {
    case email, sms
    /// Loro's own WhatsApp number sends it.
    case whatsappLoro
    /// The owner's own WhatsApp opens with the message written.
    case whatsappMine

    /// What POST /send calls it; nil for the owner's own WhatsApp (a link, not a send).
    public var channel: String? {
      switch self {
      case .email: "email"
      case .sms: "sms"
      case .whatsappLoro: "whatsapp"
      case .whatsappMine: nil
      }
    }
  }

  public struct SendOption: Equatable, Identifiable, Sendable {
    public let way: SendWay
    public let title: String
    /// Where it goes, or what is asked for first when the client has no cell or email for it.
    public let detail: String
    /// Why it can't be sent this way at all (the service isn't connected); nil when it can.
    public let blocked: String?
    /// What the client is missing for this way. Pressing it asks for that, then sends.
    public let needs: ContactLogic.Field?
    public init(way: SendWay, title: String, detail: String, blocked: String? = nil, needs: ContactLogic.Field? = nil) {
      self.way = way; self.title = title; self.detail = detail; self.blocked = blocked; self.needs = needs
    }
    public var id: String { way.rawValue }
    public var enabled: Bool { blocked == nil }
  }

  /// The ways to send one document, each with where it goes. A way the client has no cell or
  /// email for stays open: pressing it asks for that first. Only a way that isn't connected at
  /// the server is closed, with the reason.
  public static func sendOptions(customer: Customer, emailReady: Bool, smsReady: Bool, whatsappLoro: Bool, whatsappShare: String, _ w: Words) -> [SendOption] {
    let email = customer.email.trimmingCharacters(in: .whitespaces)
    let phone = customer.phone.trimmingCharacters(in: .whitespaces)
    let askEmail = w("Falta su correo: te lo pido ahora", "Their email is missing: I'll ask you for it")
    let askPhone = w("Falta su celular: te lo pido ahora", "Their cell is missing: I'll ask you for it")
    let to = phone.isEmpty ? askPhone : Phone.pretty(phone)
    let needsPhone: ContactLogic.Field? = phone.isEmpty ? .phone : nil
    var out: [SendOption] = [
      SendOption(way: .email, title: w("Por correo", "By email"), detail: email.isEmpty ? askEmail : email,
                 blocked: emailReady ? nil : w("El correo todavía no está conectado.", "Email isn't connected yet."),
                 needs: emailReady && email.isEmpty ? .email : nil),
      SendOption(way: .sms, title: w("Por mensaje (SMS)", "By text (SMS)"), detail: to,
                 blocked: smsReady ? nil : w("Los mensajes todavía no están conectados.", "Texts aren't connected yet."),
                 needs: smsReady ? needsPhone : nil),
    ]
    if whatsappLoro {
      out.append(SendOption(way: .whatsappLoro, title: w("Por WhatsApp de Loro", "On Loro's WhatsApp"), detail: to, needs: needsPhone))
    }
    // His own WhatsApp opens from a link the server writes once the client has a cell.
    out.append(SendOption(way: .whatsappMine, title: w("Desde mi WhatsApp", "From my WhatsApp"),
                          detail: phone.isEmpty ? askPhone : w("Se abre con el mensaje ya escrito", "Opens with the message written"),
                          blocked: !phone.isEmpty && whatsappShare.isEmpty ? w("Este cliente no tiene celular.", "This client has no cell number.") : nil,
                          needs: needsPhone))
    return out
  }

  /// The sentence for a failed send (DocActions.tsx); nil when the general error words fit.
  public static func sendFailure(code: String, way: SendWay, customerName: String, _ w: Words) -> String? {
    switch code {
    case "failed": return w("No se pudo enviar. El detalle quedó en el historial.", "It couldn't be sent. The details are in the history.")
    case "no_consent": return w("Este cliente no ha aceptado mensajes por WhatsApp. Márcalo en su ficha de cliente.", "This client hasn't agreed to WhatsApp messages. Tick it on their client page.")
    case "no_recipient": return way == .email ? w("Este cliente no tiene correo.", "This client has no email.") : w("Este cliente no tiene celular.", "This client has no cell number.")
    case "setup" where way == .whatsappLoro: return w("WhatsApp todavía no está listo para enviar a clientes.", "WhatsApp isn't ready to message clients yet.")
    case "demo":
      let who = firstName(customerName).isEmpty ? w("tu cliente", "your client") : firstName(customerName)
      let how = way == .email ? w("por correo", "by email") : way == .sms ? w("por mensaje de texto", "by text") : w("por WhatsApp", "on WhatsApp")
      return w("Esto es una demo: no se envió nada. En Loro, \(who) lo recibe \(how) al instante, con el enlace para pagar.",
               "This is a demo, so nothing was sent. In Loro, \(who) gets it \(how) right away, with the link to pay.")
    default: return nil
    }
  }

  // MARK: The "seen" line

  /// "María la abrió 2 veces · última vez hace 3 h", or that she hasn't yet. Nil for drafts and
  /// void documents, which no client can open.
  public static func seenLine(customerName: String, kind: DocKind, status: DocStatus, viewCount: Int, lastViewedAt: String?, _ w: Words, now: Date = Date()) -> String? {
    guard status != .draft, status != .void else { return nil }
    let first = firstName(customerName)
    let who = first.isEmpty ? w("El cliente", "The client") : first
    let it = kind == .invoice ? "la" : "lo"
    guard viewCount > 0 else {
      return w("\(who) todavía no \(it) ha abierto. Te aviso cuando \(it) abra.", "\(who) hasn't opened it yet. I'll tell you when they do.")
    }
    let times = w(viewCount == 1 ? "1 vez" : "\(viewCount) veces", viewCount == 1 ? "once" : "\(viewCount) times")
    let ago = lastViewedAt.map { Dates.ago($0, lang: w.lang, now: now) } ?? ""
    let last = ago.isEmpty ? "" : w(" · última vez \(ago)", " · last time \(ago)")
    return w("\(who) \(it) abrió \(times)\(last)", "\(who) opened it \(times)\(last)")
  }

  public static func hasBeenSeen(viewCount: Int) -> Bool { viewCount > 0 }

  // MARK: The line under the amount

  /// Where the document stands, in one line: when it's due, that it's late, when it was paid.
  public static func standing(kind: DocKind, status: DocStatus, dueDate: String, paidAt: String?, paidVia: String?, acceptedAt: String?, lateFeeCents: Int, today: String, _ w: Words) -> String {
    let f = kind == .invoice
    func day(_ iso: String?) -> String? {
      guard let iso, Dates.day(iso) != nil else { return nil }
      return Dates.long(iso, lang: w.lang)
    }
    switch status {
    case .draft:
      return w("Borrador · todavía no se ha enviado", "Draft · not sent yet")
    case .void:
      return w(f ? "Anulada" : "Anulado", "Void")
    case .paid:
      let online = paidVia == "online"
      guard let d = day(paidAt) else { return online ? w("Pagada en línea", "Paid online") : w("Pagada", "Paid") }
      return online ? w("Pagada en línea el \(d)", "Paid online on \(d)") : w("Pagada el \(d)", "Paid on \(d)")
    case .accepted:
      guard let d = day(acceptedAt) else { return w(f ? "Aceptada" : "Aceptado", "Accepted") }
      return w("\(f ? "Aceptada" : "Aceptado") el \(d)", "Accepted on \(d)")
    case .sent:
      let d = day(dueDate) ?? dueDate
      guard f else { return w("Válido hasta el \(d)", "Valid until \(d)") }
      guard isOverdue(kind: kind, status: status, dueDate: dueDate, today: today) else { return w("Vence el \(d)", "Due \(d)") }
      let late = lateFeeCents > 0 ? w(" · incluye \(Money.format(lateFeeCents, lang: w.lang)) de recargo", " · includes a \(Money.format(lateFeeCents, lang: w.lang)) late fee") : ""
      return w("Venció el \(d)\(late)", "Was due \(d)\(late)")
    }
  }

  /// The big number on a document's page: what is owed today while it's open, its total otherwise.
  public static func headlineCents(kind: DocKind, status: DocStatus, totalCents: Int, amountDueCents: Int) -> Int {
    kind == .invoice && (status == .sent || status == .draft) ? max(amountDueCents, totalCents) : totalCents
  }

  // MARK: The document's own wording (lib/document-text.ts), in the document's language

  /// "Recargo de $25.00 si se paga más de 5 días después del vencimiento." Empty when there is no late fee.
  public static func lateFeeTerms(_ fee: LateFee, kind: DocKind, lang: Lang) -> String {
    guard kind == .invoice else { return "" }
    let w = Words(lang)
    switch fee {
    case .none:
      return ""
    case .flat(let cents, let days):
      let amount = Money.format(cents, lang: lang)
      return days > 0
        ? w("Recargo de \(amount) si se paga más de \(days) días después del vencimiento.", "A \(amount) late fee applies if paid more than \(days) days after the due date.")
        : w("Recargo de \(amount) si se paga después del vencimiento.", "A \(amount) late fee applies if paid after the due date.")
    case .percent(let percent, let days):
      let pct = number(percent)
      return days > 0
        ? w("Recargo de \(pct)% al mes si se paga más de \(days) días después del vencimiento.", "A late fee of \(pct)% per month applies if paid more than \(days) days after the due date.")
        : w("Recargo de \(pct)% al mes si se paga después del vencimiento.", "A late fee of \(pct)% per month applies if paid after the due date.")
    }
  }

  /// One line per way to pay that is switched on, in the web's order.
  public static func paymentLines(_ p: PaymentMethods, lang: Lang) -> [String] {
    let w = Words(lang)
    var lines: [String] = []
    if let z = p.zelle, z.enabled { lines.append("Zelle: \(z.handle)") }
    if let v = p.venmo, v.enabled { lines.append("Venmo: \(v.handle)") }
    if let c = p.check, c.enabled { lines.append(w("Cheque — a nombre de: \(c.payableTo)", "Check — payable to: \(c.payableTo)")) }
    if let b = p.bank, b.enabled { lines.append(w("Depósito, ACH o transferencia (wire): \(b.details)", "Deposit, ACH or wire transfer: \(b.details)")) }
    if let c = p.card, c.enabled { lines.append(w("Tarjeta de crédito (enlace de pago): \(c.link)", "Credit card (payment link): \(c.link)")) }
    if p.cash?.enabled == true { lines.append(w("Efectivo", "Cash")) }
    if let o = p.other, o.enabled, !o.text.isEmpty { lines.append(o.text) }
    return lines
  }

  /// Address, phone, email, website: whichever the business filled in.
  public static func businessLines(_ b: Business) -> [String] {
    [b.address, b.phone.isEmpty ? "" : Phone.pretty(b.phone), b.email, b.website].filter { !$0.isEmpty }
  }

  /// "2 × $450.00" under a line; just the unit price is implied when the quantity is 1.
  public static func quantityLine(quantity: Double, unitPriceCents: Int, lang: Lang) -> String {
    "\(number(quantity)) × \(Money.format(unitPriceCents, lang: lang))"
  }

  /// "Impuesto (6% MD)".
  public static func taxLabel(rate: Double, state: String, lang: Lang) -> String {
    let w = Words(lang)
    return "\(w("Impuesto", "Tax")) (\(number(rate))%\(state.isEmpty ? "" : " \(state)"))"
  }

  /// 2 → "2", 1.5 → "1.5", 6.25 → "6.25".
  public static func number(_ value: Double) -> String {
    if value == value.rounded() { return String(Int(value)) }
    var s = String(format: "%.2f", value)
    while s.hasSuffix("0") { s.removeLast() }
    return s
  }

  // MARK: Where the work is done

  /// The job's address as one line; "" when the document has none (or the server doesn't keep one yet).
  public static func jobAddress(_ doc: Doc) -> String {
    (doc.jobAddress ?? "").split(whereSeparator: \.isWhitespace).joined(separator: " ")
  }
  /// "Dirección del trabajo" / "Job address": the heading on the sheet (shown in capitals).
  public static func jobAddressLabel(_ w: Words) -> String { w("Dirección del trabajo", "Job address") }
  /// "Agregar la dirección del trabajo": offered when a document that can still be changed has none.
  public static func addJobAddress(_ w: Words) -> String { w("Agregar la dirección del trabajo", "Add the job address") }
  public static func offersJobAddress(_ doc: Doc) -> Bool {
    jobAddress(doc).isEmpty && EditLogic.canEdit(kind: doc.kind, status: doc.status)
  }
  /// An address short enough to stand under the client in half the sheet (about three lines).
  public static func addressFitsInHalf(_ address: String) -> Bool { address.count <= 48 }
  /// The address in Maps: Apple's own link, which the Maps app opens. Nil for an empty address.
  public static func mapsURL(_ address: String) -> URL? {
    let line = address.split(whereSeparator: \.isWhitespace).joined(separator: " ")
    // Everything but letters, digits and - . _ ~ is escaped, so "#12", "&" and "+" stay part of the address.
    var plain = CharacterSet.alphanumerics
    plain.insert(charactersIn: "-._~")
    guard !line.isEmpty, let q = line.addingPercentEncoding(withAllowedCharacters: plain) else { return nil }
    return URL(string: "https://maps.apple.com/?q=\(q)")
  }
  public static func openInMaps(_ w: Words) -> String { w("Abrir en Mapas", "Open in Maps") }

  // MARK: People

  /// "MR" from "María Rodríguez"; "?" when there is no name.
  public static func initials(_ name: String) -> String {
    let parts = name.split(whereSeparator: { $0 == " " || $0 == "\n" || $0 == "\t" }).prefix(2)
    let letters = parts.compactMap { $0.first }.map { String($0).uppercased() }.joined()
    return letters.isEmpty ? "?" : letters
  }

  /// Whether these names can stand in half an invoice sheet on the narrowest phone without a word
  /// being broken in two: no word longer than twelve letters ("Construcciones" is fourteen).
  public static func namesFitSideBySide(_ names: [String]) -> Bool {
    !names.contains { $0.split(whereSeparator: { $0 == " " || $0 == "\n" || $0 == "-" }).contains { $0.count > 12 } }
  }

  public static func firstName(_ name: String) -> String {
    name.split(separator: " ").first.map(String.init) ?? ""
  }

  /// "1 proyecto · 3 facturas y estimados"; a part with nothing in it is left out.
  public static func clientCounts(projects: Int, documents: Int, _ w: Words) -> String {
    var parts: [String] = []
    if projects > 0 { parts.append("\(projects) " + w(projects == 1 ? "proyecto" : "proyectos", projects == 1 ? "project" : "projects")) }
    if documents > 0 { parts.append("\(documents) " + w(documents == 1 ? "factura o estimado" : "facturas y estimados", documents == 1 ? "invoice or estimate" : "invoices and estimates")) }
    return parts.joined(separator: " · ")
  }

  /// Clients whose name, company, phone or email has every word of the search.
  public static func search(_ clients: [ClientCard], _ query: String) -> [ClientCard] {
    let words = fold(query).split(separator: " ").map(String.init)
    guard !words.isEmpty else { return clients }
    let digits = query.filter(\.isNumber)
    return clients.filter { c in
      let hay = fold("\(c.name) \(c.company) \(c.email)")
      if words.allSatisfy({ hay.contains($0) }) { return true }
      return digits.count >= 3 && c.phone.filter(\.isNumber).contains(digits)
    }
  }

  /// Lower case, no accents: "María" matches "maria".
  static func fold(_ text: String) -> String {
    text.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: Locale(identifier: "es")).lowercased()
  }

  // MARK: More

  /// "Dueño" or "Equipo".
  public static func roleName(owner: Bool, _ w: Words) -> String { owner ? w("Dueño", "Owner") : w("Equipo", "Team") }

  /// "Te quedan 11 días de prueba"; nil when the account isn't on a trial.
  public static func trialLine(daysLeft: Int?, _ w: Words) -> String? {
    guard let d = daysLeft else { return nil }
    // The server rounds what is left up to whole days (lib/plans.ts), so the last day reads 1 and
    // zero only comes once the trial is over.
    if d <= 0 { return w("Tu prueba terminó", "Your trial has ended") }
    return w(d == 1 ? "Te queda 1 día de prueba" : "Te quedan \(d) días de prueba", d == 1 ? "1 day left in your trial" : "\(d) days left in your trial")
  }

  /// "7 de 20 facturas este mes"; nil when the plan has no limit.
  public static func usageLine(used: Int, limit: Int?, _ w: Words) -> String? {
    guard let limit, limit > 0 else { return nil }
    return w("\(used) de \(limit) facturas este mes", "\(used) of \(limit) invoices this month")
  }

  /// How full the month is, 0 to 1.
  public static func usageFraction(used: Int, limit: Int?) -> Double {
    guard let limit, limit > 0 else { return 0 }
    return min(1, max(0, Double(used) / Double(limit)))
  }

  // MARK: Chat

  /// The first `count` words of an answer, exactly as written (spaces and line breaks kept), for
  /// showing it word by word.
  public static func words(of text: String, upTo count: Int) -> String {
    guard count > 0 else { return "" }
    var seen = 0
    var inWord = false
    var end = text.startIndex
    for i in text.indices {
      let space = text[i].isWhitespace
      if !space && !inWord {
        if seen == count { return String(text[..<end]) }
        seen += 1
        inWord = true
      } else if space && inWord {
        inWord = false
      }
      if !space { end = text.index(after: i) }
    }
    return text
  }

  public static func wordCount(_ text: String) -> Int {
    text.split(whereSeparator: \.isWhitespace).count
  }

  /// What may be sent: trimmed, at most 2,000 characters; nil when there is nothing to send.
  public static func question(_ text: String) -> String? {
    let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
    return t.isEmpty ? nil : String(t.prefix(chatLimit))
  }
  public static let chatLimit = 2000

  /// The sentence for a failed chat (components/LoroChat.tsx).
  public static func chatError(_ error: Error, _ w: Words) -> String {
    guard let e = error as? APIError else { return w.message(for: "loro_failed") }
    if e.code == "bad_messages" { return w("Escribe tu pregunta primero.", "Type your question first.") }
    if e.planBlock || e.code == "ai_setup" || e.code == "ai_key" || e.code == "offline" { return w.error(e) }
    return w.message(for: "loro_failed")
  }

  // MARK: Web pages

  /// `WebPage` appends its path to the site with `appendingPathComponent`, which would turn the
  /// "#pagos" in "/settings#pagos" or the "?from=…" in "/projects/new?from=…" into part of the name.
  /// This moves the query or fragment onto the site's address, where appending the path keeps it.
  public static func webTarget(path: String, base: URL) -> (base: URL, path: String) {
    guard let cut = path.firstIndex(where: { $0 == "?" || $0 == "#" }) else { return (base, path) }
    let plain = String(path[..<cut])
    var rest = String(path[cut...])
    guard var c = URLComponents(url: base, resolvingAgainstBaseURL: false) else { return (base, plain) }
    if let hash = rest.firstIndex(of: "#") {
      c.fragment = String(rest[rest.index(after: hash)...])
      rest = String(rest[..<hash])
    }
    if rest.hasPrefix("?") { c.percentEncodedQuery = String(rest.dropFirst()) }
    return (c.url ?? base, plain)
  }
}
