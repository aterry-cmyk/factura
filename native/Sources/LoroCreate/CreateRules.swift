import Foundation
import LoroKit

// Every rule of making a document, as plain functions with no state and no server, so each one can
// be checked on its own (Sources/LoroChecks/CreateChecks.swift). Ported from the web app:
// components/Creator.tsx, lib/voice.ts, components/useVoice.ts, lib/money.ts, lib/validate.ts and
// lib/error-text.ts. Where the web does something, this does the same thing on the same input.

public enum CreateRules {
  // MARK: Choices

  /// When an invoice is due, in days. An estimate offers the same without 0.
  public static let dueChoices = [0, 7, 15, 30]
  public static let reminderChoices = [0, 3, 7, 14, 30]
  public static let maxItems = 50
  /// $1,000,000 a unit.
  public static let maxPriceCents = 100_000_000
  public static let maxQuantity = 100_000.0
  public static let maxLateFeeCents = 1_000_000
  /// How many lines Loro reads out before saying "y N más".
  public static let maxSpokenItems = 4

  public static let states: [(code: String, name: String)] = [
    ("AL", "Alabama"), ("AK", "Alaska"), ("AZ", "Arizona"), ("AR", "Arkansas"), ("CA", "California"),
    ("CO", "Colorado"), ("CT", "Connecticut"), ("DE", "Delaware"), ("DC", "District of Columbia"),
    ("FL", "Florida"), ("GA", "Georgia"), ("HI", "Hawaii"), ("ID", "Idaho"), ("IL", "Illinois"),
    ("IN", "Indiana"), ("IA", "Iowa"), ("KS", "Kansas"), ("KY", "Kentucky"), ("LA", "Louisiana"),
    ("ME", "Maine"), ("MD", "Maryland"), ("MA", "Massachusetts"), ("MI", "Michigan"), ("MN", "Minnesota"),
    ("MS", "Mississippi"), ("MO", "Missouri"), ("MT", "Montana"), ("NE", "Nebraska"), ("NV", "Nevada"),
    ("NH", "New Hampshire"), ("NJ", "New Jersey"), ("NM", "New Mexico"), ("NY", "New York"),
    ("NC", "North Carolina"), ("ND", "North Dakota"), ("OH", "Ohio"), ("OK", "Oklahoma"), ("OR", "Oregon"),
    ("PA", "Pennsylvania"), ("PR", "Puerto Rico"), ("RI", "Rhode Island"), ("SC", "South Carolina"),
    ("SD", "South Dakota"), ("TN", "Tennessee"), ("TX", "Texas"), ("UT", "Utah"), ("VT", "Vermont"),
    ("VA", "Virginia"), ("WA", "Washington"), ("WV", "West Virginia"), ("WI", "Wisconsin"), ("WY", "Wyoming"),
  ]
  public static func stateName(_ code: String) -> String? { states.first { $0.code == code }?.name }

  // MARK: The words that came in

  static func trimmed(_ s: String) -> String { s.trimmingCharacters(in: .whitespacesAndNewlines) }

  /// How many words were said or typed (split on any white space).
  public static func wordCount(_ text: String) -> Int { text.split(whereSeparator: \.isWhitespace).count }

  /// Not enough to send to Loro. Spoken: fewer than three words. Typed: fewer than three characters
  /// (the web's send button), because someone typing "Juan $200" meant it.
  public static func tooLittle(_ transcript: String, spoken: Bool) -> Bool {
    spoken ? wordCount(transcript) < 3 : trimmed(transcript).utf16.count < 3
  }

  /// What Loro says out loud when there's too little.
  public static func tooLittleSpoken(_ transcript: String, lang: Lang) -> String {
    let w = Words(lang)
    return wordCount(transcript) > 0
      ? w("Necesito un poco más. Dime el cliente, el trabajo y el precio.", "I need a bit more. Tell me the client, the job and the price.")
      : w("No te escuché. Toca el círculo y dime el cliente, el trabajo y el precio.", "I didn't hear you. Tap the circle and tell me the client, the job and the price.")
  }

  /// The same, as a line on screen.
  public static func tooLittleOnScreen(_ transcript: String, lang: Lang) -> String {
    let w = Words(lang)
    let said = trimmed(transcript)
    return wordCount(said) > 0
      ? w("Solo escuché «\(said)». Dime el cliente, el trabajo y el precio: «Factura para Juan, pinté la cocina, $2,200».",
          "I only heard “\(said)”. Tell me the client, the job and the price: “Invoice for Juan, painted the kitchen, $2,200.”")
      : w("No escuché nada. Toca el círculo y dime el trabajo.", "I didn't hear anything. Tap the circle and tell me the job.")
  }

  /// Something short with no client and no price ("Hola") isn't a job. Spoken input only.
  public static func notAJob(customerName: String, unitPrices: [Int], transcript: String) -> Bool {
    customerName.isEmpty && unitPrices.allSatisfy { $0 == 0 } && wordCount(transcript) < 8
  }
  public static func notAJobSpoken(lang: Lang) -> String {
    Words(lang)("No escuché un trabajo. Dime el cliente, el trabajo y el precio.", "I didn't hear a job. Tell me the client, the job and the price.")
  }
  public static func notAJobOnScreen(_ transcript: String, lang: Lang) -> String {
    let said = trimmed(transcript)
    return Words(lang)(
      "No escuché un trabajo en «\(said)». Dime el cliente, el trabajo y el precio: «Factura para Juan, pinté la cocina, $2,200».",
      "I didn't hear a job in “\(said)”. Tell me the client, the job and the price: “Invoice for Juan, painted the kitchen, $2,200.”")
  }

  /// What Loro says out loud when the first pass failed, in the voice conversation.
  public static func voiceFailure(lang: Lang) -> String {
    Words(lang)("No te entendí. Dímelo otra vez con cada cosa y su precio.", "I didn't get that. Say it again with each thing and its price.")
  }

  /// Words that are very likely a job (an amount, the word invoice or estimate, or a long sentence).
  /// The voice conversation uses it for one thing: whether Loro says "on it" right away. What the
  /// words mean is the server's reading (lib/voice-turn.ts `likelyJob`).
  public static func likelyJob(_ said: String) -> Bool {
    let t = said.lowercased()
    if t.contains(where: \.isNumber) { return true }
    let words = t.split(whereSeparator: { !$0.isLetter }).map(String.init)
    let docWords: Set<String> = ["factura", "invoice", "estimado", "estimate", "presupuesto", "cotización", "cotizacion", "quote"]
    return words.contains(where: docWords.contains) || words.count >= 8
  }

  /// How Loro asks a follow-up question out loud. In the voice conversation the first one starts
  /// with "Bien."; on the typed screen it starts with the screen's title.
  public static func spokenQuestion(_ question: String, index: Int, conversation: Bool, lang: Lang) -> String {
    guard index == 0 else { return question }
    return conversation ? "\(Words(lang)("Bien.", "Got it.")) \(question)" : "\(CreateText(lang).detailsTitle). \(question)"
  }

  /// The answers worth a second pass: only the ones that were answered, at most three.
  public static func answered(_ answers: [Answer]) -> [Answer] {
    Array(answers.map { Answer(question: trimmed($0.question), answer: trimmed($0.answer)) }.filter { !$0.question.isEmpty && !$0.answer.isEmpty }.prefix(3))
  }

  // MARK: Numbers as people type them

  /// "2,200.50" / "$2200" / "2200" → cents. Nil for anything that isn't a plain amount (lib/money.ts `parseMoney`).
  public static func parseMoney(_ text: String) -> Int? {
    let cleaned = String(trimmed(text).filter { !($0 == "$" || $0 == "," || $0.isWhitespace) })
    guard cleaned.range(of: #"^[0-9]+(\.[0-9]{1,2})?$"#, options: .regularExpression) != nil else { return nil }
    let parts = cleaned.split(separator: ".", omittingEmptySubsequences: false)
    guard parts[0].count <= 15, let whole = Int(parts[0]) else { return nil }
    var cents = 0
    if parts.count > 1 {
      let digits = parts[1].count == 1 ? parts[1] + "0" : parts[1]
      cents = Int(digits) ?? 0
    }
    return whole * 100 + cents
  }

  /// A typed number the way JavaScript's `Number()` reads it: "" is 0, "2.5" is 2.5, "dos" is nil (NaN).
  public static func number(_ text: String) -> Double? {
    let s = trimmed(text)
    if s.isEmpty { return 0 }
    guard s.range(of: #"^[+-]?([0-9]+\.?[0-9]*|\.[0-9]+)([eE][+-]?[0-9]+)?$"#, options: .regularExpression) != nil else { return nil }
    return Double(s.hasSuffix(".") ? String(s.dropLast()) : s)
  }

  /// A number as text, the way JavaScript prints it: 2 → "2", 2.5 → "2.5".
  public static func numberText(_ value: Double) -> String {
    if value == value.rounded(), abs(value) < 1e15 { return String(Int(value)) }
    return "\(value)"
  }

  /// The text for a price field: "2200" or "49.50".
  public static func priceText(_ cents: Int) -> String { Money.fieldText(cents) }

  // MARK: What Loro says

  /// Money as it should be heard: no ".00" for whole dollars (lib/voice.ts `spokenMoney`).
  public static func spokenMoney(_ cents: Int, lang: Lang) -> String { Money.format(cents, lang: lang, whole: true) }

  public struct SpokenItem: Equatable, Sendable {
    public var description: String
    public var quantity: Double
    public var unitPriceCents: Int
    public var suggested: Bool
    public init(description: String, quantity: Double, unitPriceCents: Int, suggested: Bool) {
      self.description = description; self.quantity = quantity; self.unitPriceCents = unitPriceCents; self.suggested = suggested
    }
  }

  /// What Loro says after he understood a request. Every amount comes from the items on screen,
  /// never from anything the model wrote as text (lib/voice.ts `spokenSummary`).
  public static func spokenSummary(lang: Lang, kind: DocKind, customerName: String, items: [SpokenItem], totalCents: Int, questions: [String] = []) -> String {
    let es = lang == .es
    let doc = kind == .invoice ? (es ? "factura" : "invoice") : (es ? "estimado" : "estimate")
    let who = customerName.isEmpty ? "" : (es ? " para \(customerName)" : " for \(customerName)")
    var lines = items.prefix(maxSpokenItems).map { i -> String in
      let qty = i.quantity != 1 ? "\(numberText(i.quantity)) × " : ""
      let note = i.suggested ? (es ? ", precio sugerido" : ", suggested price") : ""
      return "\(i.description), \(qty)\(spokenMoney(i.unitPriceCents, lang: lang))\(note)"
    }
    let more = items.count - lines.count
    if more > 0 { lines.append(es ? "y \(more) más" : "and \(more) more") }
    let article = es ? (kind == .invoice ? "Una" : "Un") : "An"
    var parts = [
      "\(es ? "Listo" : "Done"). \(article) \(doc)\(who): \(lines.joined(separator: "; ")).",
      "Total: \(spokenMoney(totalCents, lang: lang)).",
    ]
    if items.contains(where: \.suggested) {
      parts.append(es ? "Revisa los precios sugeridos antes de seguir." : "Check the suggested prices before you continue.")
    }
    parts.append(contentsOf: questions)
    return parts.joined(separator: " ")
  }

  /// What Loro says, in pieces he can start on quickly: sentence by sentence, with very short ones
  /// joined to the next so it never sounds choppy (components/useVoice.ts `speakPieces`). One
  /// `speak` call per piece, all asked for at once, played in order.
  public static func speakPieces(_ text: String) -> [String] {
    let flat = trimmed(text.replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression))
    let pattern = "[^.!?…]+[.!?…]+[\"»”)]*\\s*|[^.!?…]+$"
    var sentences: [String] = []
    if let re = try? NSRegularExpression(pattern: pattern) {
      let ns = flat as NSString
      for m in re.matches(in: flat, range: NSRange(location: 0, length: ns.length)) {
        let s = trimmed(ns.substring(with: m.range))
        if !s.isEmpty { sentences.append(s) }
      }
    }
    // Something short is said in one breath: cut in pieces, each sentence starts cold and it sounds read.
    if flat.utf16.count <= 170, !flat.isEmpty { return [flat] }
    var out: [String] = []
    for s in sentences {
      if let last = out.last, last.utf16.count < 25 || (out.count > 1 && last.utf16.count + s.utf16.count < 160) {
        out[out.count - 1] = "\(last) \(s)"
      } else {
        out.append(s)
      }
    }
    return out.isEmpty ? [text] : out
  }

  // MARK: The server's checks, in the person's language (lib/error-text.ts)

  private static let spanish: [(String, (NSTextCheckingResult, NSString) -> String)] = [
    (#"^The customer needs a name\.$"#, { _, _ in "Falta el nombre del cliente." }),
    (#"^That email doesn't look right\.$"#, { _, _ in "Ese correo no se ve bien." }),
    (#"^Use a 10-digit US cell number\.$"#, { _, _ in "Usa un celular de 10 dígitos." }),
    (#"^Your business needs a name\.$"#, { _, _ in "Tu negocio necesita un nombre." }),
    (#"^Use a 10-digit US phone number\.$"#, { _, _ in "Usa un teléfono de 10 dígitos." }),
    (#"^Add at least one item\.$"#, { _, _ in "Agrega por lo menos un concepto." }),
    (#"^(\d+) items at most\.$"#, { m, s in "Máximo \(s.substring(with: m.range(at: 1))) conceptos." }),
    (#"^Every item needs a description\.$"#, { _, _ in "Cada concepto necesita una descripción." }),
    (#"^Quantity must be more than 0\.$"#, { _, _ in "La cantidad tiene que ser mayor que 0." }),
    (#"^The price isn't a valid amount\.$"#, { _, _ in "Ese precio no es una cantidad válida." }),
    (#"^Confirm the suggested price for "(.*)"\.$"#, { m, s in "Confirma el precio sugerido de «\(s.substring(with: m.range(at: 1)))»." }),
    (#"^Enter the late fee amount\.$"#, { _, _ in "Escribe el monto del cargo por atraso." }),
    (#"^Grace days must be 0 to 90\.$"#, { _, _ in "Los días de gracia van de 0 a 90." }),
    (#"^The monthly percent must be between 0 and 10\.$"#, { _, _ in "El porcentaje mensual va de 0 a 10." }),
    (#"^Fill in who checks are payable to\.$"#, { _, _ in "Escribe a nombre de quién van los cheques." }),
    (#"^Fill in your Zelle email or phone\.$"#, { _, _ in "Escribe tu correo o teléfono de Zelle." }),
    (#"^Fill in your Venmo username\.$"#, { _, _ in "Escribe tu usuario de Venmo." }),
    (#"^Fill in your bank details\.$"#, { _, _ in "Escribe los datos de tu banco." }),
    (#"^Fill in your payment link\.$"#, { _, _ in "Escribe tu enlace de pago." }),
    (#"^Fill in the payment instructions\.$"#, { _, _ in "Escribe las instrucciones de pago." }),
    (#"^The payment link must start with https://$"#, { _, _ in "El enlace de pago tiene que empezar con https://" }),
    (#"^Choose at least one way to get paid\.$"#, { _, _ in "Escoge por lo menos una forma de pago." }),
    (#"^Pick a state from the list\.$"#, { _, _ in "Escoge un estado de la lista." }),
    (#"^Enter a tax rate between 0 and 30%\.$"#, { _, _ in "El impuesto va de 0 a 30%." }),
    (#"^Choose when it's due\.$"#, { _, _ in "Escoge cuándo vence." }),
    (#"^Choose how often to remind\.$"#, { _, _ in "Escoge cada cuánto recordar." }),
    (#"^Pick your trade from the list\.$"#, { _, _ in "Escoge tu oficio de la lista." }),
    (#"^Pick the state where you work\.$"#, { _, _ in "Escoge el estado donde trabajas." }),
    (#"^The tax rate must be between 0 and 30%\.$"#, { _, _ in "El impuesto va de 0 a 30%." }),
    (#"^Pick when invoices are due\.$"#, { _, _ in "Escoge cuándo vencen las facturas." }),
    (#"^Pick how often to remind\.$"#, { _, _ in "Escoge cada cuánto recordar." }),
    (#"^Pick your country\.$"#, { _, _ in "Escoge tu país." }),
    (#"^Pick a voice\.$"#, { _, _ in "Escoge una voz." }),
    (#"^Pick a language\.$"#, { _, _ in "Escoge un idioma." }),
    (#"^Pick how your business is registered\.$"#, { _, _ in "Escoge cómo está registrado tu negocio." }),
    (#"^Say whether you have an EIN\.$"#, { _, _ in "Dinos si tienes EIN." }),
  ]
  /// How many of the server's messages have a Spanish wording here (the web has 36).
  public static var spanishEntries: Int { spanish.count }

  /// "field: English message" from a 400 → the sentence to show. English: the message without its
  /// field. Spanish: its wording from the table; anything unknown comes back as it was.
  public static func errorText(_ error: String, lang: Lang) -> String {
    let msg = error.replacingOccurrences(of: #"^[A-Za-z0-9_.]+: "#, with: "", options: .regularExpression)
    guard lang == .es else { return msg }
    let ns = msg as NSString
    for (pattern, say) in spanish {
      guard let re = try? NSRegularExpression(pattern: pattern) else { continue }
      if let m = re.firstMatch(in: msg, range: NSRange(location: 0, length: ns.length)) { return say(m, ns) }
    }
    return msg
  }

  // MARK: The server's checks, run here first (lib/validate.ts `validateDraft`)

  static func emailLooksRight(_ email: String) -> Bool {
    email.range(of: #"^[^\s@]+@[^\s@]+\.[^\s@]+$"#, options: .regularExpression) != nil
  }

  /// US numbers only: 10 digits, or 11 starting with 1 → "+1XXXXXXXXXX". "" for empty, nil if invalid.
  public static func normalizePhone(_ raw: String) -> String? {
    let digits = String(raw.unicodeScalars.filter { $0.value >= 48 && $0.value <= 57 }.map(Character.init))
    if digits.isEmpty { return "" }
    if digits.count == 10 { return "+1\(digits)" }
    if digits.count == 11, digits.hasPrefix("1") { return "+\(digits)" }
    return nil
  }

  /// Everything the server would refuse about this draft, in the server's own words
  /// ("field: English message"), in the server's order. Empty means it can be saved.
  public static func validate(_ d: CreateDraft) -> [String] {
    var errors: [String] = []
    // customer
    if trimmed(d.customer.name).isEmpty { errors.append("customer.name: The customer needs a name.") }
    let email = trimmed(d.customer.email).lowercased()
    if !email.isEmpty, !emailLooksRight(email) { errors.append("customer.email: That email doesn't look right.") }
    if normalizePhone(String(trimmed(d.customer.phone).prefix(40))) == nil { errors.append("customer.phone: Use a 10-digit US cell number.") }
    // business
    if trimmed(d.business.name).isEmpty { errors.append("business.name: Your business needs a name.") }
    let bEmail = trimmed(d.business.email).lowercased()
    if !bEmail.isEmpty, !emailLooksRight(bEmail) { errors.append("business.email: That email doesn't look right.") }
    if normalizePhone(String(trimmed(d.business.phone).prefix(40))) == nil { errors.append("business.phone: Use a 10-digit US phone number.") }
    // items
    if d.lines.isEmpty { errors.append("items: Add at least one item.") }
    if d.lines.count > maxItems { errors.append("items: \(maxItems) items at most.") }
    for (i, line) in d.lines.prefix(maxItems).enumerated() {
      let description = String(trimmed(line.description).prefix(200))
      if description.isEmpty { errors.append("items.\(i): Every item needs a description.") }
      if let q = line.quantityValue, q > 0, q <= maxQuantity {} else { errors.append("items.\(i): Quantity must be more than 0.") }
      if let c = line.cents, c >= 0, c <= maxPriceCents {} else { errors.append("items.\(i): The price isn't a valid amount.") }
      if line.source == .suggested, !line.confirmed { errors.append("items.\(i): Confirm the suggested price for \"\(description)\".") }
    }
    // state, tax, dates
    let state = String(trimmed(d.state).prefix(2)).uppercased()
    if !state.isEmpty, stateName(state) == nil { errors.append("state: Pick a state from the list.") }
    if d.taxEnabled {
      if let r = number(d.taxRate), r > 0, r <= 30 {} else { errors.append("taxRate: Enter a tax rate between 0 and 30%.") }
    }
    if !(0...120).contains(d.dueDays) { errors.append("dueDays: Choose when it's due.") }
    let reminder = d.kind == .invoice ? d.reminderDays : 0
    if !reminderChoices.contains(reminder) { errors.append("reminderDays: Choose how often to remind.") }
    // late fee: an estimate isn't owed yet, so it carries none
    if d.kind == .invoice {
      switch d.lateFee {
      case .none: break
      case .flat(let amount, let grace):
        if amount <= 0 || amount > maxLateFeeCents { errors.append("lateFee: Enter the late fee amount.") }
        if !(0...90).contains(grace) { errors.append("lateFee: Grace days must be 0 to 90.") }
      case .percent(let percent, let grace):
        if !(percent > 0 && percent <= 10) { errors.append("lateFee: The monthly percent must be between 0 and 10.") }
        if !(0...90).contains(grace) { errors.append("lateFee: Grace days must be 0 to 90.") }
      }
    }
    // payment
    let p = d.payment
    var any = false
    func need(_ key: String, _ value: String, _ label: String) -> Bool {
      any = true
      if trimmed(value).isEmpty { errors.append("payment.\(key): Fill in \(label)."); return false }
      return true
    }
    if let m = p.check, m.enabled { _ = need("check", m.payableTo, "who checks are payable to") }
    if let m = p.zelle, m.enabled { _ = need("zelle", m.handle, "your Zelle email or phone") }
    if let m = p.venmo, m.enabled { _ = need("venmo", m.handle, "your Venmo username") }
    if let m = p.bank, m.enabled { _ = need("bank", m.details, "your bank details") }
    if p.cash?.enabled == true { any = true }
    if let m = p.card, m.enabled {
      if need("card", m.link, "your payment link"), trimmed(m.link).range(of: #"^https://\S+$"#, options: .regularExpression) == nil {
        errors.append("payment.card: The payment link must start with https://")
      }
    }
    if let m = p.other, m.enabled { _ = need("other", m.text, "the payment instructions") }
    if !any { errors.append("payment: Choose at least one way to get paid.") }
    return errors
  }

  /// What still stops a draft from being saved, ready to show.
  public struct Problems: Equatable, Sendable {
    /// The server's own words: "field: English message".
    public let raw: [String]
    public let lang: Lang
    public init(raw: [String], lang: Lang) { self.raw = raw; self.lang = lang }

    public var isEmpty: Bool { raw.isEmpty }
    /// A suggested price is still waiting for a yes.
    public var unconfirmed: Bool { raw.contains(where: Self.isConfirm) }
    static func isConfirm(_ e: String) -> Bool { e.contains(": Confirm the suggested price for ") }
    static func field(_ e: String) -> String { e.range(of: ": ").map { String(e[..<$0.lowerBound]) } ?? "" }

    /// The sentence for one field ("customer.email", "payment.zelle", "taxRate"…), if it has a problem.
    public func sentence(_ field: String) -> String? {
      raw.first { Self.field($0) == field }.map { CreateRules.errorText($0, lang: lang) }
    }
    /// The sentences for a field and everything under it ("payment" → payment, payment.zelle…).
    public func sentences(under field: String) -> [String] {
      raw.filter { Self.field($0) == field || Self.field($0).hasPrefix("\(field).") }.map { CreateRules.errorText($0, lang: lang) }
    }
    static func isTerm(_ e: String) -> Bool { !field(e).hasPrefix("customer") && !field(e).hasPrefix("items") }
    /// True when something in the details sheet (not the client or the lines) needs fixing.
    public var inTerms: Bool { raw.contains(where: Self.isTerm) }
    /// What needs fixing in the details sheet.
    public var termsSentences: [String] { raw.filter(Self.isTerm).map { CreateRules.errorText($0, lang: lang) } }

    /// Every problem as a sentence, in the order the page shows things: client, lines, details.
    /// Unconfirmed prices are said once, the way the review screen says it.
    public var sentences: [String] {
      var out: [String] = []
      func rank(_ e: String) -> Int {
        let f = Self.field(e)
        return f.hasPrefix("customer") ? 0 : f.hasPrefix("items") ? 1 : 2
      }
      for e in raw.enumerated().sorted(by: { (rank($0.element), $0.offset) < (rank($1.element), $1.offset) }).map(\.element) {
        let s = Self.isConfirm(e) ? CreateText(lang).confirmAll : CreateRules.errorText(e, lang: lang)
        if !out.contains(s) { out.append(s) }
      }
      return out
    }
    /// The one reason to show beside the button.
    public var reason: String? { sentences.first }
  }

  public static func problems(_ d: CreateDraft, lang: Lang) -> Problems { Problems(raw: validate(d), lang: lang) }

  // MARK: Changing a saved document

  /// How many days after it was issued a document is due: what the server is sent as `dueDays`
  /// when a saved document is changed (it counts from the document's own issue date). Dates are
  /// "YYYY-MM-DD"; kept inside what the server takes (0 to 120). Nil when a date can't be read.
  public static func dueDays(issueDate: String, dueDate: String) -> Int? {
    guard let from = Dates.day(issueDate), let to = Dates.day(dueDate) else { return nil }
    return min(120, max(0, Int((to.timeIntervalSince(from) / 86_400).rounded())))
  }

  /// The day that is `days` after "YYYY-MM-DD", written the same way. Nil when the date can't be read.
  public static func day(_ iso: String, plus days: Int) -> String? {
    guard let from = Dates.day(iso) else { return nil }
    let f = DateFormatter()
    f.locale = Locale(identifier: "en_US_POSIX")
    f.timeZone = TimeZone(identifier: "UTC")
    f.dateFormat = "yyyy-MM-dd"
    return f.string(from: from.addingTimeInterval(Double(days) * 86_400))
  }

  /// The sentence for a refused save of changes; nil when the general ones fit.
  public static func editFailure(_ e: APIError, kind: DocKind, lang: Lang) -> String? {
    let w = Words(lang)
    switch e.code {
    case "closed":
      return w.message(for: "closed")
    case "not_draft":
      // What a server from before editing sent documents answers for one that already went out.
      return w.notYet
    case "kind_changed":
      return w("Una factura no se puede volver estimado, ni al revés.", "An invoice can't become an estimate, or the other way round.")
    default:
      if e.status == 404 { return kind == .invoice ? w("Esa factura ya no existe.", "That invoice doesn't exist any more.") : w("Ese estimado ya no existe.", "That estimate doesn't exist any more.") }
      return e.notSetUp ? w.notYet : nil
    }
  }

  // MARK: The details, in plain words

  public struct Term: Equatable, Sendable, Identifiable {
    public enum Kind: String, Sendable { case due, reminders, tax, lateFee, pay, language, notes }
    public var kind: Kind
    public var text: String
    public var id: String { kind.rawValue }
  }

  /// "Vence en 15 días", "Recordatorio cada 7 días", "Sin impuesto", "Zelle, efectivo"…
  /// `issuedOn` is the day a document that already went out was issued: its days count from
  /// then, not from today, so the line says the date itself ("Vence el 4 de enero de 2027").
  public static func terms(_ d: CreateDraft, lang: Lang, issuedOn: String? = nil) -> [Term] {
    let w = Words(lang)
    var out: [Term] = []
    func days(_ n: Int) -> String { w(n == 1 ? "1 día" : "\(n) días", n == 1 ? "1 day" : "\(n) days") }
    let dueOn = issuedOn.flatMap { day($0, plus: d.dueDays) }.map { Dates.long($0, lang: lang) }
    if d.kind == .invoice {
      if let dueOn {
        out.append(Term(kind: .due, text: w("Vence el \(dueOn)", "Due \(dueOn)")))
      } else {
        out.append(Term(kind: .due, text: d.dueDays == 0 ? w("Vence al recibirla", "Due on receipt") : w("Vence en \(days(d.dueDays))", "Due in \(days(d.dueDays))")))
      }
      out.append(Term(kind: .reminders, text: d.reminderDays == 0 ? w("Sin recordatorios", "No reminders") : w("Recordatorio cada \(days(d.reminderDays))", "A reminder every \(days(d.reminderDays))")))
    } else if let dueOn {
      out.append(Term(kind: .due, text: w("Vale hasta el \(dueOn)", "Valid until \(dueOn)")))
    } else {
      out.append(Term(kind: .due, text: d.dueDays == 0 ? w("Vale solo el día de hoy", "Valid today only") : w("Vale por \(days(d.dueDays))", "Valid for \(days(d.dueDays))")))
    }
    if d.taxEnabled {
      let rate = number(d.taxRate).flatMap { $0 > 0 ? numberText($0) : nil }
      out.append(Term(kind: .tax, text: rate.map { w("Impuesto de \($0)%", "\($0)% sales tax") } ?? w("Impuesto: falta la tasa", "Sales tax: the rate is missing")))
    } else {
      out.append(Term(kind: .tax, text: w("Sin impuesto", "No sales tax")))
    }
    if d.kind == .invoice {
      switch d.lateFee {
      case .none: break
      case .flat(let amount, let grace):
        let fee = spokenMoney(amount, lang: lang)
        out.append(Term(kind: .lateFee, text: grace > 0
          ? w("Recargo de \(fee) tras \(days(grace)) de gracia", "\(fee) late fee after \(days(grace)) of grace")
          : w("Recargo de \(fee) si pagan tarde", "\(fee) late fee if paid late")))
      case .percent(let percent, let grace):
        let p = numberText(percent)
        out.append(Term(kind: .lateFee, text: grace > 0
          ? w("Recargo de \(p)% al mes tras \(days(grace)) de gracia", "\(p)% a month late fee after \(days(grace)) of grace")
          : w("Recargo de \(p)% al mes si pagan tarde", "\(p)% a month late fee if paid late")))
      }
    }
    out.append(Term(kind: .pay, text: payLine(d.payment, lang: lang)))
    if d.docLang != lang {
      out.append(Term(kind: .language, text: d.docLang == .en ? w("Documento en inglés", "Document in English") : w("Documento en español", "Document in Spanish")))
    }
    let notes = trimmed(d.notes)
    if !notes.isEmpty { out.append(Term(kind: .notes, text: "\(CreateText(lang).notesShort): \(notes)")) }
    return out
  }

  /// The details on one line: "Vence en 15 días · Recordatorio cada 7 días · Sin impuesto · Zelle, efectivo".
  public static func termsLine(_ d: CreateDraft, lang: Lang) -> String {
    terms(d, lang: lang).filter { $0.kind != .notes }.map(\.text).joined(separator: " · ")
  }

  /// The ways to get paid that are on, as a short list: "Zelle, efectivo".
  public static func payLine(_ p: PaymentMethods, lang: Lang) -> String {
    let w = Words(lang)
    var names: [String] = []
    if p.zelle?.enabled == true { names.append("Zelle") }
    if p.venmo?.enabled == true { names.append("Venmo") }
    if p.check?.enabled == true { names.append(w("cheque", "check")) }
    if p.bank?.enabled == true { names.append(w("depósito o transferencia", "bank transfer")) }
    if p.cash?.enabled == true { names.append(w("efectivo", "cash")) }
    if p.card?.enabled == true { names.append(w("tarjeta", "card")) }
    if p.other?.enabled == true { names.append(w("otra forma", "another way")) }
    guard !names.isEmpty else { return w("Falta cómo te pagan", "No way to get paid yet") }
    let line = names.joined(separator: ", ")
    return line.prefix(1).uppercased() + line.dropFirst()
  }
}
