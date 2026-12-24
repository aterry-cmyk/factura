import Foundation
import LoroKit

// The business questions as plain rules (components/SetupWizard.tsx, lib/setup.ts): the starting
// answers, what each step needs, the body sent at the end of step 6, where a server error sends
// the person, and when the Loro team's help is offered.

/// The screens of the setup, in the order they come. `prices` (the app's own: "¿Cuánto cobras?")
/// sits right after the answers are saved; the web numbers the others 1–7.
public enum SetupStep: Int, CaseIterable, Hashable, Sendable {
  case hello = 0, business, registered, contact, place, payment, voice, prices, logo, help, done

  /// The last step whose answers are saved together.
  public static let lastQuestion = SetupStep.voice
  /// How many steps the progress bar counts ("Paso n de 7").
  public static let counted = 7

  /// Where the progress bar stands on this step, 1…7. The prices step isn't one of the seven: the
  /// bar stays where the step before it left it. The help offer stays at 7.
  public var progress: Int {
    switch self {
    case .hello, .business: 1
    case .registered: 2
    case .contact: 3
    case .place: 4
    case .payment: 5
    case .voice, .prices: 6
    case .logo, .help, .done: 7
    }
  }
}

/// Something a step still needs. Each one knows its sentence.
public enum SetupIssue: Hashable, Sendable {
  case name, registration, ein, site, website, phone, email, state, taxRate
  case payNone, payDetail(PayKind), payLink

  public func message(_ lang: Lang) -> String {
    let w = Words(lang)
    switch self {
    case .name: return w("Tu negocio necesita un nombre.", "Your business needs a name.")
    case .registration: return w("Escoge cómo está registrado tu negocio.", "Pick how your business is registered.")
    case .ein: return w("Dinos si tienes EIN.", "Say whether you have an EIN.")
    case .site: return w("Dinos si tienes página web.", "Say whether you have a website.")
    case .website: return w("Escribe tu página web.", "Type your website.")
    case .phone: return w("Escribe un teléfono de 10 dígitos.", "Type a 10-digit phone number.")
    case .email: return w("Revisa el email.", "Check the email.")
    case .state: return w("Escoge el estado donde trabajas.", "Pick the state where you work.")
    case .taxRate: return w("El impuesto va de 0 a 30%.", "The tax rate must be between 0 and 30%.")
    case .payNone: return w("Escoge al menos una forma de pago y llena sus datos.", "Pick at least one way to get paid and fill in its details.")
    case .payLink: return w("El enlace de pago tiene que empezar con https://", "The payment link must start with https://")
    case .payDetail(let kind):
      switch kind {
      case .check: return w("Escribe a nombre de quién van los cheques.", "Fill in who checks are payable to.")
      case .zelle: return w("Escribe tu correo o teléfono de Zelle.", "Fill in your Zelle email or phone.")
      case .venmo: return w("Escribe tu usuario de Venmo.", "Fill in your Venmo username.")
      case .bank: return w("Escribe los datos de tu banco.", "Fill in your bank details.")
      case .card: return w("Escribe tu enlace de pago.", "Fill in your payment link.")
      case .other, .cash: return w("Escribe las instrucciones de pago.", "Fill in the payment instructions.")
      }
    }
  }
}

/// Everything the setup asks, as the person has it right now.
public struct SetupAnswers: Equatable, Sendable {
  public var lang: Lang
  public var name: String
  public var owner: String
  public var trade: String
  public var legalEntity: String?
  public var hasEin: Bool?
  public var hasSite: Bool?
  public var website: String
  public var phone: String
  public var email: String
  public var address: String
  public var state: String
  public var chargesTax: Bool
  public var taxRate: String
  public var payment: PaymentMethods
  public var dueDays: Int
  public var reminderDays: Int
  public var country: String
  public var voiceGender: String

  public init(lang: Lang = .es, name: String = "", owner: String = "", trade: String = "", legalEntity: String? = nil, hasEin: Bool? = nil, hasSite: Bool? = nil, website: String = "", phone: String = "", email: String = "", address: String = "", state: String = "", chargesTax: Bool = false, taxRate: String = "", payment: PaymentMethods = PaymentMethods(cash: .init(enabled: true)), dueDays: Int = 15, reminderDays: Int = 7, country: String = "US", voiceGender: String = "male") {
    self.lang = lang; self.name = name; self.owner = owner; self.trade = trade; self.legalEntity = legalEntity; self.hasEin = hasEin; self.hasSite = hasSite
    self.website = website; self.phone = phone; self.email = email; self.address = address; self.state = state; self.chargesTax = chargesTax; self.taxRate = taxRate
    self.payment = payment; self.dueDays = dueDays; self.reminderDays = reminderDays; self.country = country; self.voiceGender = voiceGender
  }

  /// The answers the wizard opens with: what the account already has (sign-up filled in the business
  /// name, the phone and the email), with the web's fallbacks for the rest.
  public init(settings s: Settings, ownerName: String, lang: Lang? = nil) {
    var pay = Setup.onlyEnabled(s.paymentMethods)
    if !pay.anyEnabled { pay = PaymentMethods(cash: .init(enabled: true)) }
    self.init(
      lang: lang ?? s.lang,
      name: s.name,
      owner: s.ownerName.isEmpty ? ownerName : s.ownerName,
      trade: Trade.list(s.trade).joined(separator: ","),
      legalEntity: s.legalEntity.flatMap { SetupChoices.legalEntities.contains($0) ? $0 : nil },
      hasEin: s.hasEin,
      hasSite: s.website.isEmpty ? nil : true,
      website: s.website,
      phone: s.phone.isEmpty ? "" : Phone.pretty(s.phone),
      email: s.email,
      address: s.address,
      state: Places.state(s.state) == nil ? "" : s.state,
      chargesTax: s.taxEnabled,
      taxRate: s.taxRate > 0 ? Setup.rateText(s.taxRate) : "",
      payment: pay,
      dueDays: SetupChoices.due.contains(s.dueDays) ? s.dueDays : 15,
      reminderDays: SetupChoices.reminder.contains(s.reminderDays) ? s.reminderDays : 7,
      country: Places.country(s.country) == nil ? "US" : s.country,
      voiceGender: s.voiceGender == "female" ? "female" : "male")
  }

  /// The first name Loro greets with.
  public var firstName: String { owner.split(separator: " ").first.map(String.init) ?? "" }

  // MARK: Ways to get paid

  public func isOn(_ kind: PayKind) -> Bool {
    switch kind {
    case .check: payment.check != nil
    case .zelle: payment.zelle != nil
    case .venmo: payment.venmo != nil
    case .cash: payment.cash != nil
    case .bank: payment.bank != nil
    case .card: payment.card != nil
    case .other: payment.other != nil
    }
  }

  /// Switches a way to pay on (with the web's starting detail) or off (forgetting its detail).
  public mutating func setOn(_ kind: PayKind, _ on: Bool) {
    switch kind {
    case .check: payment.check = on ? .init(enabled: true, payableTo: payment.check?.payableTo ?? name) : nil
    case .zelle: payment.zelle = on ? .init(enabled: true, handle: payment.zelle?.handle ?? String(phone.filter(\.isNumber).suffix(10))) : nil
    case .venmo: payment.venmo = on ? .init(enabled: true, handle: payment.venmo?.handle ?? "") : nil
    case .cash: payment.cash = on ? .init(enabled: true) : nil
    case .bank: payment.bank = on ? .init(enabled: true, details: payment.bank?.details ?? "") : nil
    case .card: payment.card = on ? .init(enabled: true, link: payment.card?.link ?? "") : nil
    case .other: payment.other = on ? .init(enabled: true, text: payment.other?.text ?? "") : nil
    }
  }

  public func detail(_ kind: PayKind) -> String {
    switch kind {
    case .check: payment.check?.payableTo ?? ""
    case .zelle: payment.zelle?.handle ?? ""
    case .venmo: payment.venmo?.handle ?? ""
    case .cash: ""
    case .bank: payment.bank?.details ?? ""
    case .card: payment.card?.link ?? ""
    case .other: payment.other?.text ?? ""
    }
  }

  /// Changes the detail of a way to pay that is on. Does nothing when it's off.
  public mutating func setDetail(_ kind: PayKind, _ text: String) {
    guard isOn(kind) else { return }
    switch kind {
    case .check: payment.check = .init(enabled: true, payableTo: text)
    case .zelle: payment.zelle = .init(enabled: true, handle: text)
    case .venmo: payment.venmo = .init(enabled: true, handle: text)
    case .cash: break
    case .bank: payment.bank = .init(enabled: true, details: text)
    case .card: payment.card = .init(enabled: true, link: text)
    case .other: payment.other = .init(enabled: true, text: text)
    }
  }
}

public enum Setup {
  /// A saved rate as field text: 6 → "6", 6.25 → "6.25".
  public static func rateText(_ rate: Double) -> String {
    rate == rate.rounded() ? String(Int(rate)) : String(rate)
  }

  /// Keeps only digits and one dot, the way the web's tax field does. A comma counts as the dot:
  /// that's the key the number pad shows when the phone is set to Spanish.
  public static func cleanRate(_ text: String) -> String {
    var out = ""
    for raw in text {
      let ch: Character = raw == "," ? "." : raw
      guard ch.isASCII, ch.isNumber || ch == "." else { continue }
      if ch == ".", out.contains(".") { continue }
      out.append(ch)
    }
    return out
  }

  /// Drops the ways to pay that are stored switched off, so "there" always means "on".
  public static func onlyEnabled(_ p: PaymentMethods) -> PaymentMethods {
    PaymentMethods(
      check: p.check?.enabled == true ? p.check : nil,
      zelle: p.zelle?.enabled == true ? p.zelle : nil,
      venmo: p.venmo?.enabled == true ? p.venmo : nil,
      bank: p.bank?.enabled == true ? p.bank : nil,
      cash: p.cash?.enabled == true ? p.cash : nil,
      card: p.card?.enabled == true ? p.card : nil,
      other: p.other?.enabled == true ? p.other : nil)
  }

  /// The web's phone rule here: empty is fine, otherwise 10 digits (or 11 starting with 1).
  public static func phoneOk(_ text: String) -> Bool {
    text.filter(\.isNumber).isEmpty || Phone.valid(text)
  }
  /// The web's email rule here: empty is fine, otherwise something@something.something.
  public static func emailOk(_ text: String) -> Bool {
    let t = text.trimmingCharacters(in: .whitespaces)
    return t.isEmpty || Signup.emailLooksRight(t)
  }
  public static func linkOk(_ text: String) -> Bool {
    text.trimmingCharacters(in: .whitespaces).range(of: #"^https://\S+$"#, options: .regularExpression) != nil
  }
  static func blank(_ s: String) -> Bool { s.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }

  /// What a step still needs before moving on, in the order it appears on the screen. Empty: go ahead.
  public static func issues(_ step: SetupStep, _ a: SetupAnswers) -> [SetupIssue] {
    switch step {
    case .hello, .voice, .prices, .logo, .help, .done:
      return []
    case .business:
      return blank(a.name) ? [.name] : []
    case .registered:
      var out: [SetupIssue] = []
      if a.legalEntity == nil { out.append(.registration) }
      if a.hasEin == nil { out.append(.ein) }
      if a.hasSite == nil { out.append(.site) } else if a.hasSite == true, blank(a.website) { out.append(.website) }
      return out
    case .contact:
      var out: [SetupIssue] = []
      if !phoneOk(a.phone) { out.append(.phone) }
      if !emailOk(a.email) { out.append(.email) }
      return out
    case .place:
      var out: [SetupIssue] = []
      if Places.state(a.state) == nil { out.append(.state) }
      if a.chargesTax {
        let r = Double(a.taxRate) ?? 0
        if !(r > 0 && r <= 30) { out.append(.taxRate) }
      }
      return out
    case .payment:
      guard a.payment.anyEnabled else { return [.payNone] }
      var out: [SetupIssue] = []
      for kind in PayKind.allCases where kind != .cash && a.isOn(kind) {
        if blank(a.detail(kind)) { out.append(.payDetail(kind)) } else if kind == .card, !linkOk(a.detail(kind)) { out.append(.payLink) }
      }
      return out
    }
  }

  /// False only while the step's one required answer at the top is still blank.
  public static func hasAnswer(_ step: SetupStep, _ a: SetupAnswers) -> Bool {
    step == .business ? !blank(a.name) : true
  }

  /// What goes to POST /api/setup, built the way the web wizard builds it.
  public static func body(_ a: SetupAnswers) -> SetupBody {
    SetupBody(
      business: Business(name: a.name, ownerName: a.owner, address: a.address, phone: a.phone, email: a.email, website: a.hasSite == true ? a.website : ""),
      legalEntity: a.legalEntity,
      hasEin: a.hasEin,
      trade: a.trade,
      state: a.state,
      taxRate: a.chargesTax ? (Double(a.taxRate) ?? 0) : 0,
      dueDays: a.dueDays,
      reminderDays: a.reminderDays,
      paymentMethods: a.payment,
      country: a.country,
      voiceGender: a.voiceGender,
      lang: a.lang)
  }

  /// Which step a "field: message" error belongs to (lib/setup.ts stepOfError).
  public static func step(ofError error: String) -> SetupStep {
    let field = error.split(separator: ":", maxSplits: 1, omittingEmptySubsequences: false).first.map(String.init) ?? ""
    if field.hasPrefix("business.name") || field == "trade" { return .business }
    if field == "business.website" || field == "legalEntity" || field == "hasEin" { return .registered }
    if field.hasPrefix("business.") { return .contact }
    if field == "state" || field == "taxRate" { return .place }
    if field.hasPrefix("payment") || field == "dueDays" || field == "reminderDays" { return .payment }
    return .voice
  }
  /// The earliest step any of the errors belongs to; nil when there are none.
  public static func firstStep(ofErrors errors: [String]) -> SetupStep? {
    errors.map { step(ofError: $0) }.min { $0.rawValue < $1.rawValue }
  }

  /// The Loro team's help: a website when there is none, the EIN when it's missing or the business isn't registered.
  public struct Offers: Equatable, Sendable {
    public var website: Bool
    public var ein: Bool
    public init(website: Bool, ein: Bool) { self.website = website; self.ein = ein }
    public var any: Bool { website || ein }
  }
  public static func offers(_ a: SetupAnswers) -> Offers {
    Offers(website: a.hasSite == false, ein: a.hasEin == false || a.legalEntity == "none")
  }
  /// Where the logo step leads.
  public static func afterLogo(_ a: SetupAnswers) -> SetupStep { offers(a).any ? .help : .done }

  /// The step before this one. The logo goes back to the prices, help to the logo; the first and
  /// last have none.
  public static func previous(_ step: SetupStep) -> SetupStep? {
    switch step {
    case .hello, .done: nil
    default: SetupStep(rawValue: step.rawValue - 1)
    }
  }

  /// "field: English message" from the server, as a sentence in the person's language (lib/error-text.ts).
  public static func errorText(_ raw: String, lang: Lang) -> String {
    let msg = raw.range(of: #"^[\w.]+: "#, options: .regularExpression).map { String(raw[$0.upperBound...]) } ?? raw
    guard lang == .es else { return msg }
    return spanish[msg] ?? msg
  }
  static let spanish: [String: String] = [
    "That email doesn't look right.": "Ese correo no se ve bien.",
    "Your business needs a name.": "Tu negocio necesita un nombre.",
    "Use a 10-digit US phone number.": "Usa un teléfono de 10 dígitos.",
    "Fill in who checks are payable to.": "Escribe a nombre de quién van los cheques.",
    "Fill in your Zelle email or phone.": "Escribe tu correo o teléfono de Zelle.",
    "Fill in your Venmo username.": "Escribe tu usuario de Venmo.",
    "Fill in your bank details.": "Escribe los datos de tu banco.",
    "Fill in your payment link.": "Escribe tu enlace de pago.",
    "Fill in the payment instructions.": "Escribe las instrucciones de pago.",
    "The payment link must start with https://": "El enlace de pago tiene que empezar con https://",
    "Choose at least one way to get paid.": "Escoge por lo menos una forma de pago.",
    "Pick your trade from the list.": "Escoge tu oficio de la lista.",
    "Pick the state where you work.": "Escoge el estado donde trabajas.",
    "The tax rate must be between 0 and 30%.": "El impuesto va de 0 a 30%.",
    "Pick when invoices are due.": "Escoge cuándo vencen las facturas.",
    "Pick how often to remind.": "Escoge cada cuánto recordar.",
    "Pick your country.": "Escoge tu país.",
    "Pick a voice.": "Escoge una voz.",
    "Pick a language.": "Escoge un idioma.",
    "Pick how your business is registered.": "Escoge cómo está registrado tu negocio.",
    "Say whether you have an EIN.": "Dinos si tienes EIN.",
  ]
}

// MARK: The logo file

/// Getting a picked picture ready for POST /api/settings/logo: PNG or JPEG, 1 MB at most.
public enum LogoFile {
  public static let maxBytes = 1_000_000

  public enum Problem: Error, Equatable, Sendable {
    case tooBig, badType
    public func message(_ lang: Lang) -> String {
      let w = Words(lang)
      switch self {
      case .tooBig: return w("Ese archivo pesa más de 1 MB.", "That file is over 1 MB.")
      case .badType: return w("Usa un PNG o JPG.", "Use a PNG or JPG.")
      }
    }
  }

  /// "image/png" or "image/jpeg" by the file's first bytes (the server checks the same way); nil for anything else.
  public static func mime(_ data: Data) -> String? {
    let b = [UInt8](data.prefix(8))
    if b.count >= 8, b == [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A] { return "image/png" }
    if b.count >= 3, b[0] == 0xFF, b[1] == 0xD8, b[2] == 0xFF { return "image/jpeg" }
    return nil
  }

  /// The web's two checks, as is: the right kind, and small enough.
  public static func check(_ data: Data) -> Result<String, Problem> {
    if data.count > maxBytes { return .failure(.tooBig) }
    guard let m = mime(data) else { return .failure(.badType) }
    return .success(m)
  }
}
