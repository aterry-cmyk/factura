import Foundation
import LoroKit

// The fixed lists the questions choose from, copied from the web app so both ask the same thing:
// plans (lib/plans.ts + SignupWizard's perks), US states (lib/i18n.ts), countries (lib/voice.ts),
// trades (lib/waitlist.ts), ways to get paid (lib/i18n.ts), due and reminder choices (lib/setup.ts).

/// A plan someone can pick while signing up. Every new business starts with the same free trial;
/// the plan picked is the one the Loro team switches on when it ends.
public struct PlanOption: Identifiable, Equatable, Sendable {
  public let id: String
  public let nameEs: String
  public let nameEn: String
  public let priceCents: Int
  public let perksEs: [String]
  public let perksEn: [String]
  public let popular: Bool

  /// How long every new business tries Loro for free.
  public static let trialDays = 14

  public func name(_ lang: Lang) -> String { lang == .es ? nameEs : nameEn }
  public func perks(_ lang: Lang) -> [String] { lang == .es ? perksEs : perksEn }
  /// "$49"
  public var price: String { "$\(priceCents / 100)" }
  /// "14 días gratis": the part of the offer that matters today.
  public static func trialWords(_ lang: Lang) -> String {
    Words(lang)("\(trialDays) días gratis", "\(trialDays) days free")
  }
  /// ", luego $49 al mes": what comes after it.
  public func afterTrial(_ lang: Lang) -> String {
    Words(lang)(", luego \(price) al mes", ", then \(price) a month")
  }
  /// "14 días gratis, luego $49 al mes"
  public func offer(_ lang: Lang) -> String { PlanOption.trialWords(lang) + afterTrial(lang) }

  public static let invoicing = PlanOption(
    id: "invoicing", nameEs: "Loro Invoicing", nameEn: "Loro Invoicing", priceCents: 4_900,
    perksEs: ["Facturas y estimados sin límite", "Cobros en línea y recordatorios", "1 usuario"],
    perksEn: ["Unlimited invoices and estimates", "Online payments and reminders", "1 user"], popular: true)
  public static let crm = PlanOption(
    id: "crm", nameEs: "Loro CRM", nameEn: "Loro CRM", priceCents: 25_000,
    perksEs: ["Todo lo de Invoicing", "Proyectos, órdenes de cambio y gastos", "Hasta 10 usuarios"],
    perksEn: ["Everything in Invoicing", "Projects, change orders and costs", "Up to 10 users"], popular: false)

  /// The two plans a new business picks between (the server's SIGNUP_PLANS). There is no free
  /// plan to pick any more: both start with the trial. Invoicing is the one picked to begin with.
  public static let all: [PlanOption] = [.invoicing, .crm]
  public static let defaultId = "invoicing"
  public static func find(_ id: String) -> PlanOption? { all.first { $0.id == id } }

  /// The line under the plans: nothing to pay today, and how the plan gets switched on.
  public static func trialNote(_ lang: Lang) -> String {
    Words(lang)(
      "Sin tarjeta. Al terminar la prueba, el equipo de Loro activa tu plan; el pago con tarjeta todavía no está en la app.",
      "No card needed. When the trial ends, the Loro team switches your plan on; card payments aren't in the app yet.")
  }
}

/// One thing to choose from a list: a state, a country.
public struct Place: Identifiable, Equatable, Hashable, Sendable {
  public let code: String
  public let es: String
  public let en: String
  public var id: String { code }
  public init(code: String, es: String, en: String) { self.code = code; self.es = es; self.en = en }
  public func name(_ lang: Lang) -> String { lang == .es ? es : en }
}

public enum Places {
  /// The states an invoice can be written in (lib/i18n.ts US_STATES): 50, DC and Puerto Rico.
  public static let states: [Place] = [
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
  ].map { Place(code: $0.0, es: $0.1, en: $0.1) }

  /// The countries Loro has an accent for (lib/voice.ts COUNTRIES), in the web's order.
  public static let countries: [Place] = [
    Place(code: "US", es: "Estados Unidos", en: "United States"),
    Place(code: "MX", es: "México", en: "Mexico"),
    Place(code: "PR", es: "Puerto Rico", en: "Puerto Rico"),
    Place(code: "DO", es: "República Dominicana", en: "Dominican Republic"),
    Place(code: "CU", es: "Cuba", en: "Cuba"),
    Place(code: "GT", es: "Guatemala", en: "Guatemala"),
    Place(code: "SV", es: "El Salvador", en: "El Salvador"),
    Place(code: "HN", es: "Honduras", en: "Honduras"),
    Place(code: "NI", es: "Nicaragua", en: "Nicaragua"),
    Place(code: "CO", es: "Colombia", en: "Colombia"),
    Place(code: "VE", es: "Venezuela", en: "Venezuela"),
    Place(code: "EC", es: "Ecuador", en: "Ecuador"),
    Place(code: "PE", es: "Perú", en: "Peru"),
    Place(code: "AR", es: "Argentina", en: "Argentina"),
  ]

  public static func state(_ code: String) -> Place? { states.first { $0.code == code } }
  public static func country(_ code: String) -> Place? { countries.first { $0.code == code } }

  /// The places whose name or code matches what was typed, ignoring accents and capitals.
  public static func search(_ list: [Place], _ text: String, lang: Lang) -> [Place] {
    let q = fold(text)
    guard !q.isEmpty else { return list }
    return list.filter { fold($0.name(lang)).contains(q) || fold($0.code) == q }
  }
  static func fold(_ s: String) -> String {
    s.trimmingCharacters(in: .whitespaces).folding(options: [.diacriticInsensitive, .caseInsensitive], locale: Locale(identifier: "en_US_POSIX")).lowercased()
  }
}

/// The kind of work a business does (lib/waitlist.ts TRADES).
public struct Trade: Identifiable, Equatable, Sendable {
  public let id: String
  public let es: String
  public let en: String
  public func name(_ lang: Lang) -> String { lang == .es ? es : en }

  public static let all: [Trade] = [
    Trade(id: "painting", es: "Pintura", en: "Painting"),
    Trade(id: "remodeling", es: "Remodelación", en: "Remodeling"),
    Trade(id: "roofing", es: "Techos", en: "Roofing"),
    Trade(id: "landscaping", es: "Jardinería", en: "Landscaping"),
    Trade(id: "cleaning", es: "Limpieza", en: "Cleaning"),
    Trade(id: "plumbing", es: "Plomería", en: "Plumbing"),
    Trade(id: "electrical", es: "Electricidad", en: "Electrical"),
    Trade(id: "flooring", es: "Pisos", en: "Flooring"),
    Trade(id: "drywall", es: "Drywall", en: "Drywall"),
    Trade(id: "hvac", es: "Aire acondicionado", en: "HVAC"),
    Trade(id: "concrete", es: "Concreto", en: "Concrete"),
    Trade(id: "other", es: "Otro", en: "Other"),
  ]
  public static func known(_ id: String) -> Bool { all.contains { $0.id == id } }

  // A business can do several kinds of work. They are kept the way the server keeps them: the
  // trades' ids joined by commas ("painting,drywall"), in the order he picked them.

  /// The known trades in saved text.
  public static func list(_ saved: String) -> [String] {
    var out: [String] = []
    for part in saved.split(separator: ",") {
      let id = part.trimmingCharacters(in: .whitespaces)
      if known(id), !out.contains(id) { out.append(id) }
    }
    return out
  }
  /// Saved text with one trade switched on or off.
  public static func toggled(_ id: String, in saved: String) -> String {
    var ids = list(saved)
    if let i = ids.firstIndex(of: id) { ids.remove(at: i) } else if known(id) { ids.append(id) }
    return ids.joined(separator: ",")
  }
}

/// A way to get paid, in the order the web lists them.
public enum PayKind: String, CaseIterable, Identifiable, Sendable {
  case check, zelle, venmo, cash, bank, card, other
  public var id: String { rawValue }

  public func title(_ lang: Lang) -> String {
    let w = Words(lang)
    switch self {
    case .check: return w("Cheque", "Check")
    case .zelle: return "Zelle"
    case .venmo: return "Venmo"
    case .cash: return w("Efectivo", "Cash")
    case .bank: return w("Depósito, ACH o transferencia (wire)", "Deposit, ACH or wire transfer")
    case .card: return w("Tarjeta de crédito (enlace de pago)", "Credit card (payment link)")
    case .other: return w("Otro", "Other")
    }
  }
  /// What the detail under it asks for. Cash has none.
  public func detailLabel(_ lang: Lang) -> String? {
    let w = Words(lang)
    switch self {
    case .check: return w("A nombre de", "Payable to")
    case .zelle: return w("Correo o teléfono de Zelle", "Zelle email or phone")
    case .venmo: return w("Tu usuario de Venmo (@…)", "Your Venmo username (@…)")
    case .cash: return nil
    case .bank: return w("Banco, número de ruta y de cuenta", "Bank, routing and account number")
    case .card: return w("Enlace de pago (Square, Stripe, etc.)", "Payment link (Square, Stripe, etc.)")
    case .other: return w("Instrucciones", "Instructions")
    }
  }
  public var icon: String {
    switch self {
    case .check: "signature"
    case .zelle: "bolt.fill"
    case .venmo: "at"
    case .cash: "banknote"
    case .bank: "building.columns"
    case .card: "creditcard"
    case .other: "ellipsis.bubble"
    }
  }
}

public enum SetupChoices {
  /// Days until an invoice is due (lib/setup.ts DUE_CHOICES).
  public static let due = [0, 7, 15, 30]
  /// Days between reminders (lib/types.ts REMINDER_CHOICES).
  public static let reminder = [0, 3, 7, 14, 30]
  public static let legalEntities = ["llc", "corp", "sole", "none"]

  public static func dueLabel(_ n: Int, _ lang: Lang) -> String {
    let w = Words(lang)
    return n == 0 ? w("Al recibirla", "On receipt") : w("\(n) días", "\(n) days")
  }
  public static func reminderLabel(_ n: Int, _ lang: Lang) -> String {
    let w = Words(lang)
    return n == 0 ? w("No recordar", "Don't remind") : w("Cada \(n) días", "Every \(n) days")
  }
  public static func legalLabel(_ id: String, _ lang: Lang) -> String {
    let w = Words(lang)
    switch id {
    case "llc": return w("Sí, es una LLC", "Yes, it's an LLC")
    case "corp": return w("Sí, es una corporación (Inc.)", "Yes, it's a corporation (Inc.)")
    case "sole": return w("A mi nombre (sole proprietor)", "In my own name (sole proprietor)")
    default: return w("Todavía no", "Not yet")
    }
  }
}

public enum OnboardingLinks {
  /// The waiting list on Loro's public site (lib/auth-text.ts SITE_URL + "/#lista"), where the web's
  /// "invite only" screen sends people.
  public static let waitlist = URL(string: "https://loro-ai.vercel.app/#lista")!
}
